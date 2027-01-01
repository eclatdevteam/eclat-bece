// The four shapes a player answers with, in their fixed order: red triangle, blue diamond, yellow
// circle, green square. Each stands for the option of its number, and the presenter shows the same
// four beside the options, in the same order.
export interface AnswerShape {
    index: number;
    name: string;
    /** for a reader of the page */
    label: string;
}

export const ANSWER_SHAPES: AnswerShape[] = [
    { index: 0, name: "triangle", label: "Red triangle" },
    { index: 1, name: "diamond", label: "Blue diamond" },
    { index: 2, name: "circle", label: "Yellow circle" },
    { index: 3, name: "square", label: "Green square" },
];
