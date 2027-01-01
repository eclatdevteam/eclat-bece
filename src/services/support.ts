// The support request of the resources page.
//
// The function reads who is sending from the sign-in and sends at most three messages
// an hour for one account (plan 10, item 25), so no id travels with the request.
import { supabase } from "@/integrations/supabase/client";
import { getEdgeFunctionError } from "@/lib/errorUtils";

export async function sendSupportRequest(message: string): Promise<void> {
    const { error } = await supabase.functions.invoke("send-support-email", { body: { message } });
    if (error) {
        // A refusal carries the function's own sentence, for example that the hour's three were sent.
        throw new Error(await getEdgeFunctionError(error, "Failed to send support request. Please try again."));
    }
}
