import type { User, Session } from 'better-auth';
import type { Actor } from '#lib/domain/permissions.ts';

declare global {
	namespace App {
		interface Locals {
			user?: User;
			session?: Session;
			/** Set when the signed-in user has active access to the studio app. */
			actor?: Actor;
			profile?: {
				displayName: string;
				locale: 'en' | 'hi' | null;
				defaultDashboard: 'studio' | 'finance';
			};
		}
		/** Cloudflare Workers request context (adapter-cloudflare). */
		interface Platform {
			ctx?: { waitUntil(promise: Promise<unknown>): void };
		}
	}
}

export {};
