import { existsSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';

export function resolvePowerShell7() {
  if (process.platform === 'win32') {
    // A launcher started at sign-in may have a different PATH from the terminal.
    const programFiles = [process.env.ProgramW6432, process.env.ProgramFiles];
    for (const directory of programFiles) {
      if (!directory || !isAbsolute(directory)) continue;
      const executable = join(directory, 'PowerShell', '7', 'pwsh.exe');
      if (existsSync(executable)) return executable;
    }
  }
  return 'pwsh';
}
