import { assertEquals } from 'jsr:@std/assert@1';
import { bytesText, durationText, readRelayStatus, relayStatusLines } from './relayStatus.ts';

const STATUS = { startedAt: '2026-12-12T08:00:00.000Z', connections: { gm: 1, players: 3 }, tablesServed: 1, dataBytes: 5_242_880, logBytes: 2048, freeBytes: 12 * 1024 ** 3 };

Deno.test('the relay\'s state is read field by field', () => {
  assertEquals(readRelayStatus(STATUS), STATUS);
  assertEquals(readRelayStatus({ ...STATUS, freeBytes: null })?.freeBytes, null);
  assertEquals(readRelayStatus({ ...STATUS, startedAt: 'yesterday' }), null);
  assertEquals(readRelayStatus({ ...STATUS, connections: { gm: -1, players: 0 } }), null);
  assertEquals(readRelayStatus('ok'), null);
});

Deno.test('sizes and durations read as people say them', () => {
  assertEquals(bytesText(512), '512 o');
  assertEquals(bytesText(2048), '2 Ko');
  assertEquals(bytesText(3.4 * 1024 ** 2), '3,4 Mo');
  assertEquals(durationText(0, 3 * 60_000), '3 min');
  assertEquals(durationText(0, 125 * 60_000), '2 h 05');
  assertEquals(durationText(0, (4 * 24 + 3) * 3_600_000), '4 j 3 h');
});

Deno.test('atlas status says since when the relay runs, who is connected and the room left', () => {
  const lines = relayStatusLines(STATUS, Date.parse('2026-12-12T10:05:00.000Z'));
  assertEquals(lines[0]?.endsWith('(2 h 05).'), true);
  assertEquals(lines[1], 'Connexions : 1 MJ, 3 joueurs ; 1 table servie.');
  assertEquals(lines[2], 'Données : 5 Mo, dont journaux 2 Ko ; place libre : 12 Go.');
});
