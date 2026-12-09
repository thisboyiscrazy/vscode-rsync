'use strict';

type RsyncOptions = { [key: string]: any };

export default class Rsync {
    private _options: RsyncOptions = {};
    private _include: string[] = [];
    private _exclude: string[] = [];

    set(option: string, value?: any): Rsync {
        if (option && option.indexOf('--') === 0) {
            option = option.slice(2);
        }
        this._options[option] = value === undefined ? true : value;
        return this;
    }

    unset(option: string): Rsync {
        if (option && option.indexOf('--') === 0) {
            option = option.slice(2);
        }
        delete this._options[option];
        return this;
    }

    flags(flags: string): Rsync {
        if (flags && flags.length > 0) {
            this.set(flags);
        }
        return this;
    }

    progress(show?: boolean): Rsync {
        if (show === false) {
            return this.unset('progress');
        }
        return this.set('progress');
    }

    dry(): Rsync {
        return this.set('dry-run');
    }

    include(patterns: string[] | string): Rsync {
        this._include = this._include.concat(patterns as any);
        return this;
    }

    exclude(patterns: string[] | string): Rsync {
        this._exclude = this._exclude.concat(patterns as any);
        return this;
    }

    shell(shell: string): Rsync {
        return this.set('rsh', shell);
    }

    delete(): Rsync {
        return this.set('delete');
    }

    chmod(chmod: string): Rsync {
        return this.set('chmod', chmod);
    }

    isSet(option: string): boolean {
        if (option && option.indexOf('--') === 0) {
            option = option.slice(2);
        }
        return Object.prototype.hasOwnProperty.call(this._options, option)
            || Object.prototype.hasOwnProperty.call(this._options, this._shortToLong(option));
    }

    private _shortToLong(option: string): string {
        if (option === 'n') return 'dry-run';
        return option;
    }

    args(): string[] {
        const args: string[] = [];

        // options first to preserve existing behavior
        for (const key of Object.keys(this._options)) {
            const value = this._options[key];
            if (value === false || value === undefined || value === null) {
                continue;
            }

            if (key.length === 1) {
                args.push('-' + key);
                if (value !== true) {
                    args.push(String(value));
                }
                continue;
            }

            const flag = '--' + key;
            if (value === true) {
                args.push(flag);
            } else {
                args.push(flag + '=' + String(value));
            }
        }

        for (const pattern of this._include) {
            args.push('--include=' + String(pattern));
        }
        for (const pattern of this._exclude) {
            args.push('--exclude=' + String(pattern));
        }

        return args;
    }
}
