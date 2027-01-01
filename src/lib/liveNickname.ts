// The rule of a nickname in a live game, as the database keeps it: trimmed, one space between
// words, 4 to 16 characters of letters and digits. The database has the last word, and also refuses
// a name that is taken or that holds a blocked word.
export const cleanNickname = (value: string) => value.trim().replace(/\s+/g, " ");

export function nicknameIsFine(value: string): boolean {
    const name = cleanNickname(value);
    return name.length >= 4 && name.length <= 16 && /^[A-Za-z0-9]+( [A-Za-z0-9]+)*$/.test(name);
}
