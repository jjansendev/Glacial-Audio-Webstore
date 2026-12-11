import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";
import crypto from "crypto";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatPrice(cents: number, currency = "CAD"): string {
  return `${(cents / 100).toFixed(2)} ${currency}`;
}

export function generateDownloadToken(): string {
  // Generate a cryptographically secure random token
  return crypto.randomBytes(32).toString("hex");
}

export async function hashToken(token: string): Promise<string> {
  // Use Node's built-in crypto for secure hashing
  return crypto.createHash("sha256").update(token).digest("hex");
}
