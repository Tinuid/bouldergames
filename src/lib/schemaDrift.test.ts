import { describe, it, expect } from 'vitest'
import { DIFFICULTIES, difficultyFactor } from './difficulty'
import { GAME_MODES } from './gameModes'
import { GAME_MODE_VALUES } from '../types'
// Die maßgeblichen Migrationen als Text – so prüft der Test die echten SQL-Spiegel statt
// einer Abschrift (Muster wie areas.test.ts). Kommt eine neuere Fassung des Rescale-
// Triggers oder der CHECKs dazu, hier den Import auf die neue Migration umstellen.
import difficultyMigration from '../../supabase/migrations/0024_difficulty_codes.sql?raw'
import gameModeMigration from '../../supabase/migrations/0021_game_mode.sql?raw'

// Kommentare entfernen, damit Beispiele in Kommentaren nicht mitgeparst werden.
function stripSqlComments(sql: string): string {
  return sql.replace(/--.*$/gm, '')
}

// Zahlenliste eines CHECK `… difficulty in (…)` zu einer benannten Constraint.
function checkCodes(sql: string, constraint: string): number[] {
  const re = new RegExp(String.raw`add\s+constraint\s+${constraint}\s+check\s*\(([^;]*)\)\s*;`, 'i')
  const m = stripSqlComments(sql).match(re)
  if (!m) throw new Error(`CHECK ${constraint} nicht gefunden`)
  const list = m[1].match(/difficulty\s+in\s*\(([^)]*)\)/i)
  if (!list) throw new Error(`Werteliste in ${constraint} nicht gefunden`)
  return list[1].split(',').map((v) => Number(v.trim()))
}

type CaseRule =
  | { kind: 'between'; from: number; to: number }
  | { kind: 'eq'; code: number; factor: number }
  | { kind: 'else'; factor: number }

// Das Code→Faktor-CASE der Trigger-Funktion (`<var> := case … end;`) in Regeln zerlegen.
function factorCase(sql: string, variable: 'old_f' | 'new_f'): CaseRule[] {
  const side = variable === 'old_f' ? 'old' : 'new'
  const re = new RegExp(String.raw`${variable}\s*:=\s*case([\s\S]*?)end\s*;`, 'i')
  const m = stripSqlComments(sql).match(re)
  if (!m) throw new Error(`CASE für ${variable} nicht gefunden`)
  const rules: CaseRule[] = []
  for (const raw of m[1].split(/\n/)) {
    const line = raw.trim()
    if (!line) continue
    let r = line.match(
      new RegExp(
        String.raw`^when ${side}\.difficulty between (\d+) and (\d+) then ${side}\.difficulty$`,
        'i',
      ),
    )
    if (r) {
      rules.push({ kind: 'between', from: Number(r[1]), to: Number(r[2]) })
      continue
    }
    r = line.match(new RegExp(String.raw`^when ${side}\.difficulty = (\d+) then (\d+)$`, 'i'))
    if (r) {
      rules.push({ kind: 'eq', code: Number(r[1]), factor: Number(r[2]) })
      continue
    }
    r = line.match(/^else (\d+)$/i)
    if (r) {
      rules.push({ kind: 'else', factor: Number(r[1]) })
      continue
    }
    throw new Error(`Unbekannte CASE-Zeile: ${line}`)
  }
  return rules
}

// Das CASE so auswerten, wie Postgres es täte (erster passender Zweig gewinnt).
function sqlFactor(rules: CaseRule[], code: number | null): number {
  for (const rule of rules) {
    if (rule.kind === 'between' && code != null && code >= rule.from && code <= rule.to) return code
    if (rule.kind === 'eq' && code === rule.code) return rule.factor
    if (rule.kind === 'else') return rule.factor
  }
  return 1
}

describe('Drift TS ⇄ SQL: Schwierigkeits-Codes (0024)', () => {
  const boulderCodes = checkCodes(difficultyMigration, 'boulders_difficulty_check')
  const gymCodes = checkCodes(difficultyMigration, 'gym_boulders_difficulty_check')
  const oldRules = factorCase(difficultyMigration, 'old_f')
  const newRules = factorCase(difficultyMigration, 'new_f')

  it('beide CHECKs erlauben genau die Codes aus DIFFICULTIES', () => {
    const tsCodes = DIFFICULTIES.map((d) => d.code).sort((a, b) => a - b)
    expect([...boulderCodes].sort((a, b) => a - b)).toEqual(tsCodes)
    expect([...gymCodes].sort((a, b) => a - b)).toEqual(tsCodes)
  })

  it('old_f und new_f im Rescale-Trigger sind dasselbe Mapping', () => {
    expect(newRules).toEqual(oldRules)
  })

  // Bewusst nur die per CHECK erlaubten Codes: 9/10 sind reserviert und heute unerreichbar
  // (Client ×1, Server ×9/×10 – beim Freischalten in beiden Welten gleich setzen).
  it('der Server-Faktor stimmt für jeden erlaubten Code mit dem Client überein', () => {
    for (const code of boulderCodes) {
      const option = DIFFICULTIES.find((d) => d.code === code)
      expect(sqlFactor(oldRules, code), `Code ${code}`).toBe(difficultyFactor(code))
      expect(option?.factor, `Code ${code}`).toBe(difficultyFactor(code))
    }
  })

  it('ohne Grad rechnen beide Seiten mit Faktor 1', () => {
    expect(sqlFactor(oldRules, null)).toBe(1)
    expect(difficultyFactor(null)).toBe(1)
  })
})

describe('Drift TS ⇄ SQL: Spielmodi (0021)', () => {
  function checkModes(sql: string): string[] {
    const m = stripSqlComments(sql).match(
      /add\s+constraint\s+sessions_game_mode_check\s+check\s*\(\s*game_mode\s+in\s*\(([^)]*)\)\s*\)/i,
    )
    if (!m) throw new Error('CHECK sessions_game_mode_check nicht gefunden')
    return m[1].split(',').map((v) => v.trim().replace(/^'|'$/g, ''))
  }

  it('der CHECK erlaubt genau die Werte aus GAME_MODE_VALUES', () => {
    expect([...checkModes(gameModeMigration)].sort()).toEqual([...GAME_MODE_VALUES].sort())
  })

  it('der Katalog GAME_MODES deckt jeden Wert genau einmal ab', () => {
    expect(GAME_MODES.map((m) => m.value).sort()).toEqual([...GAME_MODE_VALUES].sort())
  })
})
