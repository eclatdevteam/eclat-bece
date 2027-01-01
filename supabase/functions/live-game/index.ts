import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.76.1";
import { z } from "https://deno.land/x/zod@v3.22.4/mod.ts";

import { corsHeaders, preflight } from "../_shared/cors.ts";

// Éclat Live: what a host does to a game, one request per step. Two things are done here and
// nowhere else, because both need the service role: a step of a game (the database lets the
// service role alone write the state of a game) and a message on the game's channel (its rule
// lets the service role alone send). A player's answer does not come here: it goes from the
// phone to the database function `live_submit_answer`.
//
// The request names a game, the host code and the step. Who asks is read from the signed-in
// caller, and the database checks the flag and the host code with the caller's own sign-in:
// nothing in the body decides a permission.

const GAME_ID = z.string().uuid();
const HOST_CODE = z.string().regex(/^\d{5}$/);

const requestSchema = z.object({
  action: z.enum(["host", "remove_player"]),
  game_id: GAME_ID,
  host_code: HOST_CODE,
  step: z
    .enum(["open_lobby", "lock_lobby", "unlock_lobby", "start", "close_question", "next", "end"])
    .optional(),
  player_id: GAME_ID.optional(),
});

// What the database answers when it refuses, and the status each becomes. The code is what
// the presenter shows a message for.
const REFUSED: Record<string, number> = {
  forbidden: 403, // not an admin who may run live quizzes
  bad_code: 403, // a wrong host code; the database counts it
  locked: 429, // five wrong host codes in fifteen minutes
  not_found: 404,
  not_allowed: 409, // not a step that the game's state allows now
  no_questions: 422, // the bank has nothing for the game's subjects and topics
};

// The names of the two messages the room receives. A message is a wake-up and a shortcut in
// one: a phone or the presenter may draw from it, and each reads the game's state from the
// database again when it joins or reconnects, so a message that is lost costs nothing.
const STEP_EVENT = "step";
const REMOVED_EVENT = "player_removed";

// How long to wait for the realtime service to take a message.
const TELL_TIMEOUT_MS = 5000;

type Answer = { ok?: boolean; error?: string; state?: string; [key: string]: unknown };

const asAnswer = (value: unknown): Answer =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Answer) : {};

// What goes to the room after a step: only what everybody in the room may see at that moment.
// The game's public state is what a visitor reads by the join code. The question is as it is
// shown; its right option is a column of its own and is not part of it. The right option, the
// count of answers and the names come only with a step that has closed a question, so that
// window is over. The keys are taken one by one on purpose: nothing else of the database's
// answer is forwarded.
function roomMessage(result: Answer): Record<string, unknown> {
  const message: Record<string, unknown> = { action: result.action, game: result.game };
  for (const key of ["question", "closed", "scores", "podium"]) {
    if (result[key] !== undefined && result[key] !== null) message[key] = result[key];
  }
  return message;
}

// One message on the game's private channel, sent with the service role, the way the realtime
// client sends one over HTTP. Says whether the service took it. The key reaches no log.
async function tellTheRoom(
  supabaseUrl: string,
  serviceRoleKey: string,
  gameId: string,
  event: string,
  message: unknown,
): Promise<boolean> {
  try {
    const response = await fetch(`${supabaseUrl}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${serviceRoleKey}`,
        apikey: serviceRoleKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messages: [{ topic: `live-game:${gameId}`, event, payload: message, private: true }],
      }),
      signal: AbortSignal.timeout(TELL_TIMEOUT_MS),
    });
    return response.ok;
  } catch (err) {
    console.error("live-game: the room was not told:", (err as { message?: string })?.message);
    return false;
  }
}

serve(async (req) => {
  const cors = corsHeaders(req);
  const answer = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json", ...cors },
    });
  const refused = (result: Answer) => {
    const code = result.error ?? "unknown";
    const body: Record<string, unknown> = { ok: false, error: code };
    if (typeof result.state === "string") body.state = result.state;
    return answer(body, REFUSED[code] ?? 500);
  };
  const internal = (what: string, err: unknown) => {
    console.error(`live-game: ${what}:`, (err as { message?: string })?.message ?? err);
    return answer({ error: "Internal error occurred" }, 500);
  };

  // Handle CORS preflight
  if (req.method === "OPTIONS") {
    return preflight(req);
  }
  if (req.method !== "POST") {
    return answer({ error: "Method not allowed" }, 405);
  }

  try {
    const json = await req.json().catch(() => ({}));
    const parsed = requestSchema.safeParse(json);
    // Each action names what it needs: a step, or a player.
    const incomplete =
      parsed.success &&
      ((parsed.data.action === "host" && !parsed.data.step) ||
        (parsed.data.action === "remove_player" && !parsed.data.player_id));
    if (!parsed.success || incomplete) {
      return answer(
        {
          error: "Invalid request data",
          details: parsed.success ? "The step or the player is missing" : parsed.error.flatten(),
        },
        400,
      );
    }
    const { action, game_id, host_code } = parsed.data;

    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
    const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    // Who asks: the signed-in caller, as Auth reads the token.
    const authHeader = req.headers.get("authorization") || req.headers.get("Authorization") || "";
    if (!authHeader.toLowerCase().startsWith("bearer ")) {
      return answer({ error: "Unauthorized" }, 401);
    }
    const token = authHeader.replace(/^[Bb]earer\s+/, "").trim();
    const { data: userData, error: userError } = await createClient(
      SUPABASE_URL,
      SUPABASE_ANON_KEY,
    ).auth.getUser(token);
    if (userError || !userData.user) {
      return answer({ error: "Unauthorized" }, 401);
    }
    const callerId = userData.user.id;

    // The door: the flag and the host code, asked of the database with the caller's own
    // sign-in. A wrong code is counted there, under the caller.
    const asCaller = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data: checked, error: checkError } = await asCaller.rpc("live_host_check", {
      p_game_id: game_id,
      p_host_code: host_code,
    });
    if (checkError) return internal("live_host_check", checkError);
    const door = asAnswer(checked);
    if (!door.ok) return refused(door);

    // From here the service role acts, and only on what the door has let through.
    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

    if (action === "remove_player") {
      const { data, error } = await supabase.rpc("live_remove_player", {
        p_game_id: game_id,
        p_player_id: parsed.data.player_id,
      });
      if (error) return internal("live_remove_player", error);
      const result = asAnswer(data);
      if (!result.ok) return refused(result);
      const players = result.players;
      const delivered = await tellTheRoom(
        SUPABASE_URL,
        SERVICE_ROLE_KEY,
        game_id,
        REMOVED_EVENT,
        { player_id: parsed.data.player_id, players },
      );
      return answer({ ok: true, players, delivered });
    }

    const { data, error } = await supabase.rpc("live_host_step", {
      p_game_id: game_id,
      p_action: parsed.data.step,
      p_admin: callerId,
    });
    if (error) return internal("live_host_step", error);
    const result = asAnswer(data);
    if (!result.ok) return refused(result);

    // The step is taken. The room is told, and the presenter gets the same in the answer.
    const message = roomMessage(result);
    const delivered = await tellTheRoom(SUPABASE_URL, SERVICE_ROLE_KEY, game_id, STEP_EVENT, message);
    return answer({ ok: true, delivered, ...message });
  } catch (err) {
    console.error("live-game error:", err);
    return answer({ error: "Internal error occurred" }, 500);
  }
});
