// Lightweight replacement for deprecated "rsync" npm module.
// Provides a minimal fluent API subset used in this extension.
// It ONLY builds argument arrays. Execution is still done via spawn in execute().
// Supports: flags, progress, include, exclude, shell, delete, chmod, dry, set(option,value)

export default class Rsync {
  private _flags: string = "";
  private _progress = false;
  private _include: string[] = [];
  private _exclude: string[] = [];
  private _shell?: string;
  private _delete = false;
  private _chmod?: string;
  private _dry = false;
  private _extraOptions: string[] = [];

  // --- fluent setters ----
  flags(f: string) { this._flags = f; return this; }
  progress(p = true) { this._progress = p; return this; }
  include(patterns: string[]) { this._include.push(...patterns); return this; }
  exclude(patterns: string[]) { this._exclude.push(...patterns); return this; }
  shell(s: string) { this._shell = s; return this; }
  delete() { this._delete = true; return this; }
  chmod(mode: string) { this._chmod = mode; return this; }
  dry() { this._dry = true; return this; }
  // generic set used by code: rsync.set.apply(rsync, option)
  set(option: string, value?: string) {
    if (value === undefined || (typeof value === 'boolean' && value === true)) {
      this._extraOptions.push(`--${option}`);
    } else {
      this._extraOptions.push(`--${option}=${value}`);
    }
    return this;
  }

  // Whether -n (dry run) flag set via .dry()
  isSet(flag: string) {
    return (flag === 'n') && this._dry;
  }

  // Build argument array (without source/dest paths)
  args(): string[] {
    const args: string[] = [];

    if(this._flags) args.push('-' + this._flags);
    if(this._progress) args.push('--progress');
    if(this._delete) args.push('--delete');
    if(this._dry) args.push('--dry-run');
    if(this._chmod) args.push(`--chmod=${this._chmod}`);

    this._include.forEach(p => args.push('--include', p));
    this._exclude.forEach(p => args.push('--exclude', p));

    if(this._shell) args.push('-e', this._shell);

    args.push(...this._extraOptions);
    return args;
  }

  command(): string {
    return 'rsync ' + this.args().join(' ');
  }
}

