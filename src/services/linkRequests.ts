// The answer a student gives to a parent's link request.
//
// One database function does it, in one transaction: the caller must be the student the
// request was made for, and the request must still be open (plan 10, item 27). The browser
// used to write the request, the student's parent and the parent's notification itself, in
// three writes.
import { supabase } from "@/integrations/supabase/client";

export async function respondToLinkRequest(requestId: string, accept: boolean): Promise<void> {
    const { error } = await supabase.rpc("respond_to_link_request", {
        p_request_id: requestId,
        p_accept: accept,
    });
    if (error) throw error;
}
