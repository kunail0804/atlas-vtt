import { assertEquals } from 'jsr:@std/assert@1';
import { messageShows, showWithoutTerminal } from './system.ts';

const TEXT = 'Le menu d\'Atlas a besoin d\'un terminal.';

/** A runner that has only `installed` and records what it was asked to run. */
function machine(installed: readonly string[]): { runner: (command: string, args: string[]) => Promise<{ code: number }>; ran: string[][] } {
  const ran: string[][] = [];
  return {
    ran,
    runner: (command, args) => {
      ran.push([command, ...args]);
      return Promise.resolve({ code: installed.includes(command) ? 0 : -1 });
    },
  };
}

Deno.test('without a terminal, the message is shown by the first dialog or notification the machine has (#230)', async () => {
  const zenity = machine(['zenity', 'kdialog', 'notify-send']);
  assertEquals(await showWithoutTerminal(TEXT, 'linux', zenity.runner), 'zenity');
  assertEquals(zenity.ran, [['zenity', '--info', '--title=Atlas', `--text=${TEXT}`]]);
  const kde = machine(['kdialog']);
  assertEquals(await showWithoutTerminal(TEXT, 'linux', kde.runner), 'kdialog');
  assertEquals(kde.ran.map(([command]) => command), ['zenity', 'kdialog']);
  assertEquals(await showWithoutTerminal(TEXT, 'linux', machine(['notify-send']).runner), 'notify-send');
  assertEquals(await showWithoutTerminal(TEXT, 'darwin', machine(['osascript']).runner), 'osascript');
});

Deno.test('a machine with none of them shows nothing and does not fail, and Windows has its console (#230)', async () => {
  assertEquals(await showWithoutTerminal(TEXT, 'linux', machine([]).runner), null);
  const windows = machine(['powershell']);
  assertEquals(await showWithoutTerminal(TEXT, 'windows', windows.runner), null);
  assertEquals(windows.ran, []);
  assertEquals(messageShows('darwin', 'a "quoted" text')[0]?.[1][1], 'display dialog "a \\"quoted\\" text" with title "Atlas" buttons {"OK"} default button "OK"');
});
