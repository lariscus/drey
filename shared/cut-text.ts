/** At most `max` characters of the text; what was cut ends with an ellipsis. */
export const cutText = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
