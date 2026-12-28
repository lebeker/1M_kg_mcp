import type { User } from './user';

export const CALLER = Symbol('Caller');
export type Caller = Readonly<User>;
