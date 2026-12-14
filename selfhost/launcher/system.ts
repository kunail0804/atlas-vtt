import { ensureDir, logFile, stateDir } from './paths.ts';

/** A failure the GM can act on: `message` says what happened and what to do, in French. */
export class UserError extends Error {}

/** How the GM types the launcher in a terminal, for the commands the messages name. */
export const COMMAND = Deno.build.os === 'windows' ? '.\\atlas.exe' : './atlas';

export async function log(line: string): Promise<void> {
  try {
    await ensureDir(stateDir());
    await Deno.writeTextFile(logFile(), `${new Date().toISOString()} ${line}\n`, { append: true });
  } catch {
    // The log is a help, never a reason to fail.
  }
}

/** Runs a program; never through a shell, so nothing in an argument is ever read as a command. */
export async function run(command: string, args: string[], options: { env?: Record<string, string>; stdin?: string; capture?: boolean } = {}): Promise<{ code: number; stdout: string; stderr: string }> {
  // `capture: false` for programs that leave a process behind (xdg-open's browser): it would hold
  // captured pipes open, and reading them to the end would never finish.
  const output = options.capture === false ? 'null' : 'piped';
  try {
    const child = new Deno.Command(command, {
      args, stdout: output, stderr: output, stdin: options.stdin === undefined ? 'null' : 'piped',
      ...(options.env === undefined ? {} : { env: options.env }),
    }).spawn();
    if (options.stdin !== undefined) {
      const writer = child.stdin.getWriter();
      await writer.write(new TextEncoder().encode(options.stdin));
      await writer.close();
    }
    if (options.capture === false) return { code: (await child.status).code, stdout: '', stderr: '' };
    const result = await child.output();
    const decoder = new TextDecoder();
    return { code: result.code, stdout: decoder.decode(result.stdout), stderr: decoder.decode(result.stderr) };
  } catch (error) {
    // A program that is not installed: the caller decides what that means.
    return { code: -1, stdout: '', stderr: String(error) };
  }
}

export async function openBrowser(url: string): Promise<boolean> {
  const result = Deno.build.os === 'windows'
    ? await run('rundll32', ['url.dll,FileProtocolHandler', url])
    : await run('xdg-open', [url], { capture: false });
  return result.code === 0;
}

/** A folder chosen in the system's dialog; null when there is no dialog or the GM cancelled. */
/** What a folder dialog gave: a folder, the GM's cancel, or no dialog on this machine. */
export type FolderPick = { readonly path: string } | 'cancelled' | 'no-dialog';

/** What a dialog's run says: the folder chosen, the GM's cancel (any other ending), or that the dialog could not start (`-1`). */
function dialogPick(result: { code: number; stdout: string }): FolderPick {
  if (result.code === -1) return 'no-dialog';
  const path = result.stdout.trim();
  return result.code === 0 && path !== '' ? { path } : 'cancelled';
}

export async function pickFolder(title: string): Promise<FolderPick> {
  if (Deno.build.os === 'windows') {
    const script = 'Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.FolderBrowserDialog; '
      + `$d.Description = '${title.replace(/'/g, "''")}'; $d.ShowNewFolderButton = $false; `
      + 'if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($d.SelectedPath) }';
    return dialogPick(await run('powershell', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script]));
  }
  for (const [command, args] of [['zenity', ['--file-selection', '--directory', `--title=${title}`]], ['kdialog', ['--getexistingdirectory', Deno.env.get('HOME') ?? '/', '--title', title]]] as const) {
    const pick = dialogPick(await run(command, [...args]));
    if (pick !== 'no-dialog') return pick;
  }
  return 'no-dialog';
}

/** How a message is shown to a GM who has no terminal, in the order tried: the first tool this machine has shows it. */
export function messageShows(os: string, text: string): readonly (readonly [string, readonly string[]])[] {
  if (os === 'darwin') return [['osascript', ['-e', `display dialog ${JSON.stringify(text)} with title "Atlas" buttons {"OK"} default button "OK"`]]];
  // Windows opens a console for a double-click: the message is read there.
  if (os === 'windows') return [];
  return [
    ['zenity', ['--info', '--title=Atlas', `--text=${text}`]],
    ['kdialog', ['--title', 'Atlas', '--msgbox', text]],
    ['notify-send', ['Atlas', text]],
  ];
}

/**
 * Shows `text` where a GM without a terminal sees it (a dialog, else a notification), and answers the
 * tool that showed it; null where this machine has none of them, which is no failure.
 */
export async function showWithoutTerminal(text: string, os: string = Deno.build.os, runner: (command: string, args: string[]) => Promise<{ code: number }> = run): Promise<string | null> {
  for (const [command, args] of messageShows(os, text)) {
    if ((await runner(command, [...args])).code !== -1) return command;
  }
  return null;
}

let ended = false;

/** The GM's answer, trimmed; '' once the input ended (Ctrl+C, Ctrl+D, no terminal), which `inputEnded` then reports. */
export function ask(question: string): string {
  const answer = prompt(question);
  if (answer === null) ended = true;
  return (answer ?? '').trim();
}

/** Whether an answer was refused by Ctrl+C or Ctrl+D, or never came because nothing is typing. */
export function inputEnded(): boolean {
  return ended;
}

/** Whether `answer` is yes (o, oui); anything else is no. */
export function isYes(answer: string): boolean {
  const lower = answer.toLowerCase();
  return lower === 'o' || lower === 'oui';
}

export function pause(): void {
  ask('Appuie sur Entrée pour continuer…');
}
