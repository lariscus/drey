/** `DREY_SERVICE=off`: this Drey starts and adopts no Drey Service. The e2e launch sets it for every spec that does not ask for one. */
export const SERVICE_ENV = 'DREY_SERVICE';

/** `DREY_SERVICE_REVIVAL=off`: a crashed service is not brought back. The e2e fixture sets it, since its teardown ends the service while Drey is still open. */
export const SERVICE_REVIVAL_ENV = 'DREY_SERVICE_REVIVAL';

type Env = Readonly<Record<string, string | undefined>>;

const isOff = (env: Env, name: string): boolean => env[name]?.trim().toLowerCase() === 'off';

export const serviceOff = (env: Env): boolean => isOff(env, SERVICE_ENV);

export const serviceRevivalOff = (env: Env): boolean => isOff(env, SERVICE_REVIVAL_ENV);
