/** One of the owner's certificates as the question shows it: what tells it from the others, and nothing else of it. */
export interface CertificateChoice {
  readonly name: string;
  readonly issuer: string;
  /** Until when it is valid, in ms. */
  readonly until: number;
}

/** Main -> window: a site asks a tab of the owner's for a certificate. */
export interface CertificateQuestion {
  readonly id: string;
  /** Scheme, host and port of the site that asks. */
  readonly site: string;
  /** The place the tab shows, when that is another than the site that asks; null otherwise. */
  readonly page: string | null;
  readonly choices: readonly CertificateChoice[];
}

/** Window -> main: the place of the certificate in `choices`, or null to send none. */
export interface CertificateAnswer {
  readonly id: string;
  readonly choice: number | null;
}
