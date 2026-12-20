import GLib from 'gi://GLib';
import Meta from 'gi://Meta';

type PointerCallback = (x: number, y: number) => void;

class PointerWatch {
  constructor(
    private watcher: PointerWatcher,
    readonly interval: number,
    readonly callback: PointerCallback,
  ) {}

  remove() {
    this.watcher.removeWatch(this);
  }
}

/**
 * Tracks pointer movement on GNOME Shell 46–51.
 *
 * GNOME Shell 51 removed the private ui/pointerWatcher.js module and
 * exposes pointer movement through Meta.CursorTracker's
 * position-invalidated signal. Older supported releases use polling.
 */
export class PointerWatcher {
  private watches: PointerWatch[] = [];
  private cursorTracker: Meta.CursorTracker | null = null;
  private positionInvalidatedId = 0;
  private timeoutId = 0;
  private pointerX: number | null = null;
  private pointerY: number | null = null;

  addWatch(interval: number, callback: PointerCallback): PointerWatch {
    this.updatePointer();

    const watch = new PointerWatch(this, interval, callback);
    this.watches.push(watch);
    this.updateSource();

    return watch;
  }

  removeWatch(watch: PointerWatch) {
    const index = this.watches.indexOf(watch);
    if (index === -1) return;

    this.watches.splice(index, 1);
    this.updateSource();
  }

  private updateSource() {
    this.removeSource();
    if (this.watches.length === 0) return;

    // position-invalidated is available in GNOME Shell 51. Connecting by
    // signal name inside try/catch keeps this module compatible with 46–50.
    try {
      this.cursorTracker = global.backend?.get_cursor_tracker
        ? global.backend.get_cursor_tracker()
        : (Meta.CursorTracker as any).get_for_display(global.display);

      this.positionInvalidatedId = this.cursorTracker.connect(
        'position-invalidated',
        () => this.updatePointer(),
      );
      return;
    } catch {
      this.cursorTracker = null;
      this.positionInvalidatedId = 0;
    }

    const interval = Math.min(...this.watches.map((watch) => watch.interval));
    this.timeoutId = GLib.timeout_add(
      GLib.PRIORITY_DEFAULT,
      interval,
      () => {
        this.updatePointer();
        return GLib.SOURCE_CONTINUE;
      },
    );
    GLib.Source.set_name_by_id(this.timeoutId, '[pointer-tracker] pointer watcher');
  }

  private removeSource() {
    if (this.positionInvalidatedId && this.cursorTracker) {
      this.cursorTracker.disconnect(this.positionInvalidatedId);
      this.positionInvalidatedId = 0;
    }
    this.cursorTracker = null;

    if (this.timeoutId) {
      GLib.Source.remove(this.timeoutId);
      this.timeoutId = 0;
    }
  }

  private getPointer(): [number, number] {
    if (this.cursorTracker) {
      const [point] = (this.cursorTracker as any).get_pointer();
      return [point.x, point.y];
    }

    const [x, y] = global.get_pointer();
    return [x, y];
  }

  private updatePointer() {
    const [x, y] = this.getPointer();
    if (this.pointerX === x && this.pointerY === y) return;

    this.pointerX = x;
    this.pointerY = y;

    // A callback may remove its own watch, so only advance if the same watch
    // remains at this position in the list.
    for (let i = 0; i < this.watches.length; ) {
      const watch = this.watches[i];
      watch.callback(x, y);
      if (watch === this.watches[i]) i++;
    }
  }
}

let pointerWatcher: PointerWatcher | null = null;

export function getPointerWatcher(): PointerWatcher {
  pointerWatcher ??= new PointerWatcher();
  return pointerWatcher;
}
