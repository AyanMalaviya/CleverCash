// src/bootstrap.ts
/**
 * Early runtime initialization to ensure globalThis.expo exists before
 * expo-modules-core evaluates EventEmitter.ts.
 */
if (!(globalThis as any).expo) {
  class SimpleEventEmitter {
    private listeners = new Map<string, Set<Function>>();

    addListener(eventName: string, listener: Function) {
      if (!this.listeners.has(eventName)) {
        this.listeners.set(eventName, new Set());
      }
      this.listeners.get(eventName)!.add(listener);
      return {
        remove: () => {
          this.listeners.get(eventName)?.delete(listener);
        },
      };
    }

    removeListener(eventName: string, listener: Function) {
      this.listeners.get(eventName)?.delete(listener);
    }

    removeAllListeners(eventName?: string) {
      if (eventName) {
        this.listeners.delete(eventName);
      } else {
        this.listeners.clear();
      }
    }

    emit(eventName: string, ...args: any[]) {
      this.listeners.get(eventName)?.forEach(fn => {
        try {
          fn(...args);
        } catch (e) {
          console.error('EventEmitter error:', e);
        }
      });
    }

    listenerCount(eventName: string) {
      return this.listeners.get(eventName)?.size ?? 0;
    }

    startObserving() {}
    stopObserving() {}
  }

  (globalThis as any).expo = {
    EventEmitter: SimpleEventEmitter,
    NativeModule: SimpleEventEmitter,
    SharedObject: SimpleEventEmitter,
    SharedRef: SimpleEventEmitter,
    modules: (globalThis as any).ExpoDomWebView?.expoModulesProxy ?? {},
  };
}

