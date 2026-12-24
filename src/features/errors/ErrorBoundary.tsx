// src/features/errors/ErrorBoundary.tsx
import { useRouteError, isRouteErrorResponse, Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Alert, Container } from "reactstrap";
import { ActionButton } from "../../shared/buttons";
import { isStaleChunkError } from "../../lib/staleChunk";

export const ErrorBoundary: React.FC = () => {
  const error = useRouteError();
  const { t } = useTranslation();

  const homeButton = (
    <Link to="/">
      <ActionButton intent="confirm">{t("errors.goHome")}</ActionButton>
    </Link>
  );

  // Handle different error types
  if (isRouteErrorResponse(error)) {
    // HTTP errors (404, 500, etc.)
    if (error.status === 404) {
      return (
        <Container className="mt-5">
          <Alert color="warning">
            <h1>404 — {t("errors.pageNotFound")}</h1>
            <p>{t("errors.pageNotFoundBody")}</p>
            {homeButton}
          </Alert>
        </Container>
      );
    }

    if (error.status === 401) {
      return (
        <Container className="mt-5">
          <Alert color="danger">
            <h1>401 — {t("errors.unauthorizedTitle")}</h1>
            <p>{t("errors.unauthorizedBody")}</p>
            <Link to="/login">
              <ActionButton intent="confirm">{t("auth.signIn")}</ActionButton>
            </Link>
          </Alert>
        </Container>
      );
    }

    if (error.status === 500) {
      return (
        <Container className="mt-5">
          <Alert color="danger">
            <h1>500 — {t("errors.serverErrorTitle")}</h1>
            <p>{t("errors.serverErrorBody")}</p>
          </Alert>
        </Container>
      );
    }
  }

  // A route that cannot be fetched because it belongs to the build before last
  // is not a crash the reader can do anything about, and the browser reports it
  // as a MIME type complaint. The recovery in main.tsx reloads for this on its
  // own; this is what is left when it has already spent its one reload.
  if (isStaleChunkError(error)) {
    return (
      <Container className="mt-5">
        <Alert color="info">
          <h1>{t("errors.outdatedTitle")}</h1>
          <p>{t("errors.outdatedBody")}</p>
          <ActionButton intent="confirm" onClick={() => window.location.reload()}>
            {t("errors.reload")}
          </ActionButton>
        </Alert>
      </Container>
    );
  }

  // JavaScript errors
  if (error instanceof Error) {
    return (
      <Container className="mt-5">
        <Alert color="danger">
          <h1>{t("errors.genericTitle")}</h1>
          <p>{error.message}</p>
          {import.meta.env.DEV && <pre className="mt-3">{error.stack}</pre>}
          <div className="mt-3">{homeButton}</div>
        </Alert>
      </Container>
    );
  }

  // Unknown error
  return (
    <Container className="mt-5">
      <Alert color="danger">
        <h1>{t("errors.unknownTitle")}</h1>
        <p>{t("errors.unexpectedBody")}</p>
        {homeButton}
      </Alert>
    </Container>
  );
};
