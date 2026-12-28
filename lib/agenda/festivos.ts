// Colombian public holidays (Ley 51 de 1983, "Ley Emiliani"), computed per year.

const DAY = 86_400_000

const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const utc = (year: number, month: number, day: number) => Date.UTC(year, month - 1, day)

// Easter Sunday (anonymous Gregorian algorithm).
function easter(year: number) {
    const a = year % 19
    const b = Math.floor(year / 100)
    const c = year % 100
    const d = Math.floor(b / 4)
    const e = b % 4
    const f = Math.floor((b + 8) / 25)
    const g = Math.floor((b - f + 1) / 3)
    const h = (19 * a + b - d - g + 15) % 30
    const i = Math.floor(c / 4)
    const k = c % 4
    const l = (32 + 2 * e + 2 * i - h - k) % 7
    const m = Math.floor((a + 11 * h + 22 * l) / 451)
    const month = Math.floor((h + l - 7 * m + 114) / 31)
    const day = ((h + l - 7 * m + 114) % 31) + 1
    return utc(year, month, day)
}

// Holidays moved by law to the following Monday when they fall on another weekday.
const nextMonday = (ms: number) => ms + ((8 - new Date(ms).getUTCDay()) % 7) * DAY

const cache = new Map<number, Set<string>>()

export function holidays(year: number): Set<string> {
    const cached = cache.get(year)
    if (cached) return cached
    const e = easter(year)
    const fixed = [[1, 1], [5, 1], [7, 20], [8, 7], [12, 8], [12, 25]].map(([m, d]) => utc(year, m, d))
    const moved = [[1, 6], [3, 19], [6, 29], [8, 15], [10, 12], [11, 1], [11, 11]].map(([m, d]) => nextMonday(utc(year, m, d)))
    const fromEaster = [
        e - 3 * DAY, // Jueves Santo
        e - 2 * DAY, // Viernes Santo
        e + 43 * DAY, // Ascensión
        e + 64 * DAY, // Corpus Christi
        e + 71 * DAY, // Sagrado Corazón
    ]
    const set = new Set([...fixed, ...moved, ...fromEaster].map(iso))
    cache.set(year, set)
    return set
}

export const isHoliday = (date: string) => holidays(Number(date.slice(0, 4))).has(date)
