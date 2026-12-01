import type { ReactNode } from "react";

/** Volet natif commun aux réglages d’écriture et aux champs facultatifs du profil. */
export function SettingsDisclosure({ id, title, summary, name, initiallyOpen, children }: {
  id?: string;
  title: string;
  summary?: string;
  name?: string;
  initiallyOpen?: boolean;
  children: ReactNode;
}) {
  return (
    <details id={id} className="settings-disclosure" name={name} open={initiallyOpen}>
      <summary>
        <strong>{title}</strong>
        {summary && <small>{summary}</small>}
      </summary>
      <div className="disclosure-fields">{children}</div>
    </details>
  );
}
