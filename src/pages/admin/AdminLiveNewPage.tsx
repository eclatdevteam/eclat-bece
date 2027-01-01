import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
    Form,
    FormControl,
    FormDescription,
    FormField,
    FormItem,
    FormLabel,
    FormMessage,
} from "@/components/ui/form";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Loader2, ArrowLeft, Dices, Copy, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { fetchCohortTopics } from "@/lib/cohortTables";
import { queryKeys } from "@/lib/queryKeys";
import { shortQuestionsWarning } from "@/lib/liveSetup";
import { LiveRefused, createLiveGame, fetchLiveScopeCount } from "@/services/live";
import { rememberHostCode } from "@/lib/liveHostCode";

/** A whole number typed in an input: kept as text in the form, checked here, made a number on submit. */
const wholeNumber = (min: number, max: number, what: string) =>
    z
        .string()
        .trim()
        .min(1, `Choose the ${what}.`)
        .refine((value) => /^\d+$/.test(value), "Whole numbers only.")
        .refine((value) => Number(value) >= min, `At least ${min}.`)
        .refine((value) => Number(value) <= max, `At most ${max}.`);

const formSchema = z.object({
    title: z
        .string()
        .trim()
        .min(3, "The title must be at least 3 characters.")
        .max(80, "The title must be at most 80 characters."),
    classYear: z.enum(["year_6", "year_9"]),
    // "mixed": a set from every subject of the cohort
    subject: z.string(),
    // empty: every topic of the subject
    topics: z.array(z.string()),
    questionCount: wholeNumber(1, 40, "number of questions"),
    questionSeconds: wholeNumber(2, 120, "seconds to read"),
    answerSeconds: wholeNumber(5, 120, "seconds to answer"),
    guestsAllowed: z.boolean(),
    hostCode: z.string().regex(/^\d{5}$/, "The host code is five digits."),
});

type FormValues = z.infer<typeof formSchema>;

/** The names the database gives the fields of a game, to the fields of the form. */
const FORM_FIELD_OF: Record<string, keyof FormValues | undefined> = {
    title: "title",
    class_year: "classYear",
    question_count: "questionCount",
    question_seconds: "questionSeconds",
    answer_seconds: "answerSeconds",
    guests_allowed: "guestsAllowed",
    host_code: "hostCode",
    topics: "topics",
};

const MIXED = "mixed";

/** A host code of five digits, made in the browser. The admin may type one instead. */
const makeHostCode = () => {
    const digits = new Uint32Array(5);
    crypto.getRandomValues(digits);
    return Array.from(digits, (n) => n % 10).join("");
};

interface Created {
    gameId: string;
    joinCode: string;
    title: string;
    hostCode: string;
}

/** A line of advice on the setup page: what the bank holds, for the admin's eyes only. */
function BankNotice({ children, testId }: { children: string; testId?: string }) {
    return (
        <p role="status" data-testid={testId} className="flex items-start gap-2 text-sm text-amber-800 dark:text-amber-300">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <span>{children}</span>
        </p>
    );
}

export default function AdminLiveNewPage() {
    const navigate = useNavigate();
    const [busy, setBusy] = useState(false);
    const [refusal, setRefusal] = useState<string | null>(null);
    const [created, setCreated] = useState<Created | null>(null);

    const form = useForm<FormValues>({
        resolver: zodResolver(formSchema),
        defaultValues: {
            title: "",
            classYear: "year_6",
            subject: MIXED,
            topics: [],
            questionCount: "10",
            questionSeconds: "10",
            answerSeconds: "20",
            guestsAllowed: false,
            hostCode: "",
        },
    });

    const classYear = form.watch("classYear");
    const subject = form.watch("subject");

    // The subjects and topics of the cohort, without any number: the size of the bank is not shown here.
    const topicsQuery = useQuery({
        queryKey: queryKeys.cohortTopics(classYear),
        queryFn: () => fetchCohortTopics(classYear),
        staleTime: 10 * 60 * 1000,
    });
    const topicsBySubject = topicsQuery.data ?? {};
    const subjectNames = Object.keys(topicsBySubject).sort((a, b) => a.localeCompare(b));
    const shownSubjects = subjectNames.filter((name) => name === subject);

    // Another class has other subjects and topics: the choice starts again.
    useEffect(() => {
        form.setValue("subject", MIXED);
        form.setValue("topics", []);
    }, [classYear, form]);

    const pickSubject = (name: string) => {
        form.setValue("subject", name, { shouldValidate: true });
        form.setValue("topics", []);
    };

    // Whether the questions chosen hold as many as the game asks. Asked for one subject and a
    // number in range only: a mixed game draws on the whole cohort. The answer is a warning and
    // nothing more: the game can still be made, with what the bank has.
    const topics = form.watch("topics");
    const questionCount = form.watch("questionCount");
    const wanted = /^\d+$/.test(questionCount.trim()) ? Number(questionCount.trim()) : 0;
    const asking = subject !== MIXED && wanted >= 1 && wanted <= 40;
    const scopeCountQuery = useQuery({
        queryKey: queryKeys.liveScopeCount(classYear, subject, [...topics].sort(), wanted),
        queryFn: () => fetchLiveScopeCount({ classYear, subject, topics, wanted }),
        enabled: asking,
        staleTime: 5 * 60 * 1000,
        retry: false,
    });
    const scopeWarning = asking
        ? shortQuestionsWarning(scopeCountQuery.data, wanted, { subject, topics })
        : null;

    const onSubmit = async (values: FormValues) => {
        setBusy(true);
        setRefusal(null);
        try {
            const { gameId, joinCode } = await createLiveGame({
                title: values.title,
                classYear: values.classYear,
                subject: values.subject === MIXED ? null : values.subject,
                topics: values.topics,
                questionCount: Number(values.questionCount),
                questionSeconds: Number(values.questionSeconds),
                answerSeconds: Number(values.answerSeconds),
                guestsAllowed: values.guestsAllowed,
                hostCode: values.hostCode,
            });
            setCreated({ gameId, joinCode, title: values.title.trim(), hostCode: values.hostCode });
        } catch (error) {
            if (error instanceof LiveRefused) {
                const formField = error.field ? FORM_FIELD_OF[error.field] : undefined;
                if (formField) {
                    form.setError(formField, { type: "server", message: error.message });
                }
                setRefusal(error.message);
            } else {
                console.error("Error creating live quiz:", error);
                setRefusal("The live quiz could not be created. Try again.");
            }
        } finally {
            setBusy(false);
        }
    };

    if (created) {
        const copyCode = async () => {
            try {
                await navigator.clipboard.writeText(created.joinCode);
                toast.success("Game code copied");
            } catch {
                toast.error("Could not copy the code");
            }
        };
        return (
            <div className="max-w-2xl mx-auto space-y-6">
                <Link
                    to="/admin/live"
                    className="text-sm text-muted-foreground hover:text-foreground flex items-center gap-1"
                >
                    <ArrowLeft className="h-4 w-4" />
                    Live quizzes
                </Link>
                <Card>
                    <CardHeader>
                        <CardTitle>Your live quiz is ready</CardTitle>
                        <CardDescription>"{created.title}"</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-6">
                        <div className="rounded-2xl border-2 border-dashed p-6 text-center">
                            <p className="text-sm text-muted-foreground">
                                Game code. Players type it to join, once the lobby is open.
                            </p>
                            <p data-testid="join-code" className="text-6xl font-black tracking-[0.3em] py-4">
                                {created.joinCode}
                            </p>
                            <p className="text-xs text-muted-foreground">
                                The code is shown here once. Find it again on the page of the game, behind
                                its host code.
                            </p>
                            <Button variant="outline" size="sm" className="mt-4" onClick={copyCode}>
                                <Copy className="h-4 w-4" />
                                Copy the code
                            </Button>
                        </div>
                        <div className="flex flex-wrap gap-2">
                            <Button
                                onClick={() => {
                                    // The host code was just typed: it is kept for this tab, so the game opens at once.
                                    rememberHostCode(created.gameId, created.hostCode);
                                    navigate(`/admin/live/${created.gameId}`);
                                }}
                            >
                                Open the game
                            </Button>
                            <Button variant="outline" asChild>
                                <Link to="/admin/live">Back to the list</Link>
                            </Button>
                        </div>
                    </CardContent>
                </Card>
            </div>
        );
    }

    return (
        <div className="max-w-2xl mx-auto space-y-6">
            <Link
                to="/admin/live"
                className="text-sm text-muted-foreground hover:text-foreground flex items-center gap-1"
            >
                <ArrowLeft className="h-4 w-4" />
                Live quizzes
            </Link>
            <div>
                <h1 className="text-3xl font-bold tracking-tight">New live quiz</h1>
                <p className="text-muted-foreground">
                    Choose the questions and the pace. The game code is given by the database.
                </p>
            </div>

            <Form {...form}>
                <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6" noValidate>
                    <Card>
                        <CardHeader>
                            <CardTitle>The game</CardTitle>
                            <CardDescription>What the players see and what they are asked.</CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-6">
                            <FormField
                                control={form.control}
                                name="title"
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel>Title</FormLabel>
                                        <FormControl>
                                            <Input placeholder="Friday quiz: fractions" maxLength={80} {...field} />
                                        </FormControl>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                                <FormField
                                    control={form.control}
                                    name="classYear"
                                    render={({ field }) => (
                                        <FormItem>
                                            <FormLabel>Class</FormLabel>
                                            <Select onValueChange={field.onChange} value={field.value}>
                                                <FormControl>
                                                    <SelectTrigger>
                                                        <SelectValue placeholder="Choose a class" />
                                                    </SelectTrigger>
                                                </FormControl>
                                                <SelectContent>
                                                    <SelectItem value="year_6">Year 6</SelectItem>
                                                    <SelectItem value="year_9">Year 9</SelectItem>
                                                </SelectContent>
                                            </Select>
                                            <FormMessage />
                                        </FormItem>
                                    )}
                                />
                                <FormField
                                    control={form.control}
                                    name="subject"
                                    render={({ field }) => (
                                        <FormItem>
                                            <FormLabel>Subject</FormLabel>
                                            <Select onValueChange={pickSubject} value={field.value}>
                                                <FormControl>
                                                    <SelectTrigger>
                                                        <SelectValue placeholder="Choose a subject" />
                                                    </SelectTrigger>
                                                </FormControl>
                                                <SelectContent>
                                                    <SelectItem value={MIXED}>Mixed: every subject</SelectItem>
                                                    {subjectNames.map((name) => (
                                                        <SelectItem key={name} value={name}>
                                                            {name}
                                                        </SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                            <FormMessage />
                                        </FormItem>
                                    )}
                                />
                            </div>

                            <FormField
                                control={form.control}
                                name="topics"
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel>Topics</FormLabel>
                                        <FormDescription>
                                            {subject === MIXED
                                                ? "A mixed game takes every topic of every subject."
                                                : "None ticked: every topic of the subject."}
                                        </FormDescription>
                                        {subject === MIXED ? (
                                            <p className="text-sm text-muted-foreground rounded-md border border-dashed p-3">
                                                To pick topics, choose one subject.
                                            </p>
                                        ) : topicsQuery.isError ? (
                                            <p role="alert" className="text-sm text-muted-foreground">
                                                The topics could not be loaded. The game draws from the whole{" "}
                                                subject.
                                            </p>
                                        ) : shownSubjects.length === 0 ? (
                                            <p className="text-sm text-muted-foreground">
                                                {topicsQuery.isLoading ? "Loading the topics..." : "No topics listed."}
                                            </p>
                                        ) : (
                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto rounded-md border p-3">
                                                {(topicsBySubject[subject] ?? []).map((topic) => (
                                                    <label
                                                        key={topic}
                                                        className="flex items-start gap-2 text-sm font-normal"
                                                    >
                                                        <Checkbox
                                                            checked={field.value.includes(topic)}
                                                            onCheckedChange={(checked) =>
                                                                field.onChange(
                                                                    checked
                                                                        ? [...field.value, topic]
                                                                        : field.value.filter((t) => t !== topic),
                                                                )
                                                            }
                                                        />
                                                        {topic}
                                                    </label>
                                                ))}
                                            </div>
                                        )}
                                        {scopeWarning && <BankNotice testId="topics-warning">{scopeWarning}</BankNotice>}
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
                                <FormField
                                    control={form.control}
                                    name="questionCount"
                                    render={({ field }) => (
                                        <FormItem>
                                            <FormLabel>Questions</FormLabel>
                                            <FormControl>
                                                <Input type="number" min={1} max={40} {...field} />
                                            </FormControl>
                                            <FormMessage />
                                        </FormItem>
                                    )}
                                />
                                <FormField
                                    control={form.control}
                                    name="questionSeconds"
                                    render={({ field }) => (
                                        <FormItem>
                                            <FormLabel>Seconds to read</FormLabel>
                                            <FormControl>
                                                <Input type="number" min={2} max={120} {...field} />
                                            </FormControl>
                                            <FormMessage />
                                        </FormItem>
                                    )}
                                />
                                <FormField
                                    control={form.control}
                                    name="answerSeconds"
                                    render={({ field }) => (
                                        <FormItem>
                                            <FormLabel>Seconds to answer</FormLabel>
                                            <FormControl>
                                                <Input type="number" min={5} max={120} {...field} />
                                            </FormControl>
                                            <FormMessage />
                                        </FormItem>
                                    )}
                                />
                            </div>
                            <FormField
                                control={form.control}
                                name="guestsAllowed"
                                render={({ field }) => (
                                    <FormItem className="flex flex-row items-center justify-between rounded-lg border p-3">
                                        <div className="space-y-0.5">
                                            <FormLabel>Allow guests</FormLabel>
                                            <FormDescription>
                                                Players without an account join under a nickname.
                                            </FormDescription>
                                        </div>
                                        <FormControl>
                                            <Switch checked={field.value} onCheckedChange={field.onChange} />
                                        </FormControl>
                                    </FormItem>
                                )}
                            />
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader>
                            <CardTitle>The host code</CardTitle>
                            <CardDescription>
                                Five digits that open this game for you on the admin side. The players'
                                game code does not open it, and this code lets nobody join.
                            </CardDescription>
                        </CardHeader>
                        <CardContent>
                            <FormField
                                control={form.control}
                                name="hostCode"
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel>Host code</FormLabel>
                                        <div className="flex gap-2">
                                            <FormControl>
                                                <Input
                                                    inputMode="numeric"
                                                    autoComplete="off"
                                                    maxLength={5}
                                                    placeholder="Five digits"
                                                    className="text-center text-lg tracking-[0.5em]"
                                                    {...field}
                                                    onChange={(e) =>
                                                        field.onChange(e.target.value.replace(/\D/g, "").slice(0, 5))
                                                    }
                                                />
                                            </FormControl>
                                            <Button
                                                type="button"
                                                variant="outline"
                                                onClick={() => field.onChange(makeHostCode())}
                                            >
                                                <Dices className="h-4 w-4" />
                                                Make one
                                            </Button>
                                        </div>
                                        <FormDescription>
                                            Keep it for yourself: you type it to run the game.
                                        </FormDescription>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />
                        </CardContent>
                    </Card>

                    {scopeWarning && <BankNotice>{scopeWarning}</BankNotice>}

                    {refusal && (
                        <p role="alert" className="text-sm text-destructive">
                            {refusal}
                        </p>
                    )}

                    <div className="flex flex-wrap gap-2">
                        <Button type="submit" disabled={busy}>
                            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                            Create the live quiz
                        </Button>
                        <Button type="button" variant="outline" asChild>
                            <Link to="/admin/live">Cancel</Link>
                        </Button>
                    </div>
                </form>
            </Form>
        </div>
    );
}
