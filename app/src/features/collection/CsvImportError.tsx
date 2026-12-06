import { TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toCoreError } from "@/api/core";
import { errorText } from "@/api/notify";
import { Alert } from "@/components/ui/misc";

/** Why a CSV import refused the file: the reason, and the lines to correct (20 at most). */
export function CsvImportError({ error }: { error: unknown }) {
  const { t } = useTranslation();
  const core = toCoreError(error);
  const lines = core.code === "CSV_INVALID_ROWS" ? core.fields : [];
  return (
    <Alert
      tone="error"
      icon={<TriangleAlert aria-hidden className="size-4 text-error" />}
      title={lines.length ? t("collectionSettings.invalidRows") : errorText(core)}
    >
      {lines.length > 0 && (
        <ul className="flex flex-col gap-0.5 font-mono text-code">
          {lines.slice(0, 20).map((f, i) => (
            <li key={i}>
              {t("collectionSettings.line", {
                line: f.line ?? "?",
                field: f.path,
                reason:
                  t(`collectionSettings.reasons.${f.code}`, { defaultValue: f.code }) +
                  (f.value ? ` (${f.value})` : ""),
              })}
            </li>
          ))}
        </ul>
      )}
    </Alert>
  );
}
