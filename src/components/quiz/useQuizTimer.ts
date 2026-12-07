import { useState, useEffect, useRef } from "react";
import { toast } from "sonner";

interface UseQuizTimerOptions {
  quizComplete: boolean;
  loading: boolean;
  onExpire: () => void | Promise<void>;
}

export function useQuizTimer({ quizComplete, loading, onExpire }: UseQuizTimerOptions) {
  const [assignmentDuration, setAssignmentDuration] = useState<number | null>(null);
  const [timeLeft, setTimeLeft] = useState<number | null>(null);
  const onExpireRef = useRef(onExpire);

  useEffect(() => {
    onExpireRef.current = onExpire;
  }, [onExpire]);

  useEffect(() => {
    if (timeLeft === null || quizComplete || loading) return;

    if (timeLeft <= 0) {
      toast.warning("Time has expired! Submitting your answers now...", {
        duration: 4000,
      });
      void onExpireRef.current();
      return;
    }

    const interval = setInterval(() => {
      setTimeLeft((prev) => (prev !== null ? prev - 1 : null));
    }, 1000);

    return () => clearInterval(interval);
  }, [timeLeft, quizComplete, loading]);

  return {
    assignmentDuration,
    setAssignmentDuration,
    timeLeft,
    setTimeLeft,
  };
}
