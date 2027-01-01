const MB = 1_000_000;

/** The size of a package in whole megabytes, and a tenth where it has less than one. */
export const packageMegabytes = (bytes: number): number => (bytes < MB ? Math.max(0.1, Math.round((bytes / MB) * 10) / 10) : Math.round(bytes / MB));
