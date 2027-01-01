// The administrator accounts, for the admin page that manages users.
import { supabase } from "@/integrations/supabase/client";

/**
 * Removes an administrator, for an active super admin. One database function does it and
 * writes the audit entry in the same transaction (plan 10, item 31). The sign-in and the
 * profile stay: the person can still sign in, as an ordinary user.
 */
export async function removeAdmin(adminId: string): Promise<void> {
    const { error } = await supabase.rpc("remove_admin", { p_admin_id: adminId });
    if (error) throw error;
}
