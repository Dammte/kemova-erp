"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui";
import { ErrorScreen, errorStyles } from "@/components/feedback/ErrorScreen";
import { technicalDetails } from "@/components/feedback/technicalDetails";

const clock = new Intl.DateTimeFormat("es-ES", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Madrid",
});

/**
 * Design 4 «Algo ha fallado». No technical codes: the time is what a partner
 * needs to find the failure in the server log.
 */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const [at] = useState(() => clock.format(new Date()));
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <ErrorScreen
      eyebrow="Algo ha fallado"
      title="Kemova no ha podido terminar"
      lead={`No es culpa tuya. Lo último que guardaste sigue a salvo. Vuelve a intentarlo; si se repite, avisa al administrador y dile la hora: ${at}.`}
      children={
        <details className={errorStyles.details}>
          <summary>Detalles técnicos (para el administrador)</summary>
          <pre className={errorStyles.detailText}>{technicalDetails(error, at)}</pre>
        </details>
      }
      actions={
        <>
          <Button variant="primary" onClick={reset}>
            Reintentar
          </Button>
          <Button variant="ghost" onClick={() => window.location.assign("/panel")}>
            Ir al Panel
          </Button>
        </>
      }
    />
  );
}
