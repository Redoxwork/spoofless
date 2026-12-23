// Same first 4 and last 4 hex characters, different address.
export const lookalike = (a, b) => a !== b && a.slice(2, 6) === b.slice(2, 6) && a.slice(-4) === b.slice(-4);
