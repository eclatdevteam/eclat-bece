// A shape as a button: the whole of it is the shape, for a thumb. The names of the four are in
// lib/liveShapes, where the presenter reads them too.
import { Circle, Diamond, Square, Triangle } from "lucide-react";
import { cn } from "@/lib/utils";
import { ANSWER_SHAPES } from "@/lib/liveShapes";

const COLOURS = [
    "bg-red-500 text-white",
    "bg-blue-500 text-white",
    "bg-yellow-400 text-slate-900",
    "bg-green-500 text-white",
];

const ICONS = [Triangle, Diamond, Circle, Square];

/** The shape of an option, drawn on its colour. */
export function ShapeIcon({ index, className }: { index: number; className?: string }) {
    const Icon = ICONS[index] ?? Square;
    return <Icon className={cn("h-10 w-10", className)} strokeWidth={2.5} fill="currentColor" aria-hidden="true" />;
}

/** A shape as a button: the whole of it is the shape, for a thumb. */
export function ShapeButton({
    index,
    disabled,
    chosen,
    onClick,
}: {
    index: number;
    disabled: boolean;
    chosen: boolean;
    onClick: () => void;
}) {
    const shape = ANSWER_SHAPES[index];
    return (
        <button
            type="button"
            data-testid={`shape-${shape.name}`}
            aria-label={shape.label}
            aria-pressed={chosen}
            disabled={disabled}
            onClick={onClick}
            className={cn(
                "flex aspect-square w-full items-center justify-center rounded-2xl transition",
                "active:scale-95 disabled:opacity-60 disabled:active:scale-100",
                COLOURS[index],
                chosen && "ring-4 ring-white ring-offset-2 ring-offset-slate-950 scale-105",
            )}
        >
            <ShapeIcon index={index} className="h-14 w-14 sm:h-16 sm:w-16" />
        </button>
    );
}
