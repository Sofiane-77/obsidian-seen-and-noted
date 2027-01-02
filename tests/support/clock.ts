// What the sites write, in universal time, for an hour on the clock of whoever runs the tests
export const utc = (local: string): string => new Date(local).toISOString();
// The same without letters: "2026-05-02 12:00:00"
export const plainUtc = (local: string): string => utc(local).slice(0, 19).replace('T', ' ');
