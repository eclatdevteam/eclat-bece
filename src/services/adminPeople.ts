// Data for the admin screens that do not manage users.
//
// None of it is read from profiles, students, parents or schools directly. Reading
// those tables needs canManageUsers (plan 7.10), and an admin may hold the flag of
// one of these screens and not that one. Each function here calls a database
// function that checks the flag of its own screen and returns only what the screen
// showed before.
import { supabase } from "@/integrations/supabase/client";

export interface PeopleCounts {
    students: number;
    parents: number;
    schools: number;
}

/** Three counts, for any active admin. The dashboard and the analytics page. */
export async function fetchPeopleCounts(): Promise<PeopleCounts> {
    const { data, error } = await supabase.rpc("get_admin_people_counts");
    if (error) throw error;
    const row = data?.[0];
    return {
        students: row?.student_count ?? 0,
        parents: row?.parent_count ?? 0,
        schools: row?.school_count ?? 0,
    };
}

export interface StudentsExportRow {
    student_id: string;
    full_name: string | null;
    email: string | null;
    class_year: string | null;
    onboarding_completed: boolean | null;
    created_at: string;
}

/** Every student with their name and e-mail, for the reports page. Needs canViewAnalytics. */
export async function fetchStudentsExport(): Promise<StudentsExportRow[]> {
    const { data, error } = await supabase.rpc("get_admin_students_export");
    if (error) throw error;
    return (data ?? []) as StudentsExportRow[];
}

export interface QuizResultsExportRow {
    id: string;
    subject: string;
    score: number;
    total_questions: number;
    correct_answers: number;
    completed_at: string;
    class_year: string | null;
    student_name: string | null;
}

/** The newest 1000 quiz results with the student's name and class, for the reports page. Needs canViewAnalytics. */
export async function fetchQuizResultsExport(): Promise<QuizResultsExportRow[]> {
    const { data, error } = await supabase.rpc("get_admin_quiz_results_export");
    if (error) throw error;
    return (data ?? []) as QuizResultsExportRow[];
}

export interface FlagPerson {
    studentName: string;
    studentEmail: string;
    resolverName: string | null;
}

/**
 * Who flagged and who resolved, by flag id, for the flag reports page. Needs canManageFlags.
 * A failed call is logged and gives an empty map: the page then shows "Unknown", as it did
 * when an embedded read came back empty.
 */
export async function fetchFlagPeople(flagIds: string[]): Promise<Record<string, FlagPerson>> {
    if (flagIds.length === 0) return {};
    const { data, error } = await supabase.rpc("get_admin_flag_people", { p_flag_ids: flagIds });
    if (error) {
        console.error("Error fetching flag people:", error);
        return {};
    }
    const people: Record<string, FlagPerson> = {};
    for (const row of data ?? []) {
        people[row.flag_id] = {
            studentName: row.student_name ?? "",
            studentEmail: row.student_email ?? "",
            resolverName: row.resolver_name ?? null,
        };
    }
    return people;
}
