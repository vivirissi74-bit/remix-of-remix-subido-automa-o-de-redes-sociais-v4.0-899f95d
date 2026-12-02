import { assertEquals } from 'jsr:@std/assert@1';
import { brandReadingActive } from '../../functions/_shared/brand-autopilot.ts';

Deno.test('brandReadingActive: running recente trava; parado há mais de 15 min libera', () => {
  const now = Date.parse('2026-11-12T12:00:00Z');
  assertEquals(brandReadingActive({ value: { status: 'running' }, updated_at: '2026-11-12T11:50:00Z' }, now), true);
  assertEquals(brandReadingActive({ value: { status: 'running' }, updated_at: '2026-11-12T11:44:00Z' }, now), false);
  assertEquals(brandReadingActive({ value: { status: 'running' }, updated_at: null }, now), true);
  assertEquals(brandReadingActive({ value: { status: 'done' }, updated_at: '2026-11-12T11:59:00Z' }, now), false);
  assertEquals(brandReadingActive(null, now), false);
});
