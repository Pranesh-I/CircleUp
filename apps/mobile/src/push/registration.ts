/** What the registration needs from the phone and from the gateway. */
export interface Ports {
  /** Firebase's address of this app on this phone. */
  token(): Promise<string>;
  /** Makes that address invalid, so that nothing sent to it arrives. */
  forgetToken(): Promise<void>;
  register(token: string): Promise<string>;
  unregister(deviceId: string): Promise<void>;
}

/** Tells the gateway where to send this person's push messages, and stops them when the person signs out. */
export class Registration {
  readonly #ports: Ports;
  #token?: string;
  #deviceId?: string;
  /** One step after the other: signing out must not be overtaken by a registration that is still running. */
  #queue: Promise<unknown> = Promise.resolve();

  constructor(ports: Ports) {
    this.#ports = ports;
  }

  /**
   * Registers also an address that is already registered: the server forgets one that Google refused, and nothing tells the app.
   * `renewed` is the address that Firebase has just reported. Asking for it again would report it again, without end.
   */
  start(renewed?: string): Promise<void> {
    return this.#next(async () => {
      const token = renewed ?? await this.#ports.token();
      if (renewed !== undefined && token === this.#token) return;
      this.#deviceId = await this.#ports.register(token);
      this.#token = token;
    });
  }

  /** Never fails: signing out also works without a network. */
  stop(): Promise<void> {
    return this.#next(async () => {
      const deviceId = this.#deviceId;
      this.#token = this.#deviceId = undefined;
      await Promise.allSettled([deviceId ? this.#ports.unregister(deviceId) : undefined, this.#ports.forgetToken()]);
    });
  }

  #next(step: () => Promise<void>): Promise<void> {
    const result = this.#queue.then(step);
    this.#queue = result.catch(() => undefined);
    return result;
  }
}
