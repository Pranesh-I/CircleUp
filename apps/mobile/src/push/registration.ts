/** The last registration, kept while the app is closed. */
export interface Registered { token: string; deviceId: string }

/** What the registration needs from the phone and from the gateway. */
export interface Ports {
  /** Firebase's address of this app on this phone. */
  token(): Promise<string>;
  /** Makes that address invalid, so that nothing sent to it arrives. */
  forgetToken(): Promise<void>;
  register(token: string): Promise<string>;
  unregister(deviceId: string): Promise<void>;
  recall(): Promise<Registered | undefined>;
  remember(registered: Registered | undefined): Promise<void>;
}

/** Tells the gateway where to send this person's push messages, and stops them when the person signs out. */
export class Registration {
  readonly #ports: Ports;
  #token?: string;
  #deviceId?: string;
  /** An address that Google refused. Firebase may still report it. */
  #dead?: string;
  /** One step after the other: signing out must not be overtaken by a registration that is still running. */
  #queue: Promise<unknown> = Promise.resolve();

  constructor(ports: Ports) {
    this.#ports = ports;
  }

  /**
   * Registers also an address that is already registered. The server gives it the same device ID again, unless it has removed
   * the device because Google refused the address. Firebase keeps such an address, so the app has to ask for a new one.
   * `renewed` is the address that Firebase has just reported. Asking for it again would report it again, without end.
   */
  start(renewed?: string): Promise<void> {
    return this.#next(async () => {
      const token = renewed ?? await this.#ports.token();
      if (renewed !== undefined && (token === this.#token || token === this.#dead)) return;
      const last = await this.#ports.recall().catch(() => undefined);
      const deviceId = await this.#ports.register(token);
      if (last?.token !== token || last.deviceId === deviceId) return this.#keep({ token, deviceId });
      await this.#ports.forgetToken();
      this.#dead = token;
      await this.#ports.unregister(deviceId).catch(() => undefined);
      const fresh = await this.#ports.token();
      await this.#keep({ token: fresh, deviceId: await this.#ports.register(fresh) });
    });
  }

  /** Never fails: signing out also works without a network. */
  stop(): Promise<void> {
    return this.#next(async () => {
      const deviceId = this.#deviceId;
      this.#token = this.#deviceId = undefined;
      await Promise.allSettled([deviceId ? this.#ports.unregister(deviceId) : undefined, this.#ports.forgetToken(), this.#ports.remember(undefined)]);
    });
  }

  async #keep(registered: Registered): Promise<void> {
    this.#token = registered.token;
    this.#deviceId = registered.deviceId;
    await this.#ports.remember(registered).catch(() => undefined);
  }

  #next(step: () => Promise<void>): Promise<void> {
    const result = this.#queue.then(step);
    this.#queue = result.catch(() => undefined);
    return result;
  }
}
