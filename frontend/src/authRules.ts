// Same rules the backend enforces
const MIN_PASSWORD = 8
export const PASSWORD_RULES: { label: string; test: (p: string) => boolean }[] = [
  { label: 'Starts with a capital letter', test: (p) => /^\p{Lu}/u.test(p) },
  { label: 'At least one number', test: (p) => /\d/.test(p) },
  { label: 'At least one special character (e.g. @ # $ !)', test: (p) => /[^\p{L}\p{N}]/u.test(p) },
  { label: `At least ${MIN_PASSWORD} characters`, test: (p) => p.length >= MIN_PASSWORD },
]

export const isStrongPassword = (p: string) => PASSWORD_RULES.every((rule) => rule.test(p))

export const CODE_LENGTH = 6
