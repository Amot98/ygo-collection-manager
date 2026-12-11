import { Inbox } from "lucide-react";
import type { ReactNode } from "react";
import type { ImportJob_Serialize as ImportJob } from "@/bindings";
import { CardThumb } from "@/components/domain/CardThumb";
import { GalleryGrid, GalleryTile } from "@/components/domain/GalleryTile";
import {
  AttributeIcon,
  BanlistIndicator,
  ConditionChip,
  FirstEditionBadge,
  FrameChip,
  LanguageTag,
  LevelIndicator,
  OwnershipBadge,
  PrintingDetails,
  RarityBadge,
} from "@/components/domain/chips";
import { ActiveFilterChip, StatCard } from "@/components/domain/layout";
import { Price, PriceTrend, Sparkline } from "@/components/domain/price";
import { EmptyState } from "@/components/feedback/EmptyState";
import { Button } from "@/components/ui/button";
import { Alert, Progress, Skeleton, Spinner } from "@/components/ui/misc";
import { ATTRIBUTES, CONDITIONS, FRAMES, LANGUAGES, RARITIES } from "@/domain/vocabulary";
import { ImportTaskCard, StatusChip } from "@/features/settings/DataSettings";

const HISTORY = [1210, 1180, 1305, 1290, 1420, 1388].map((trendCents, i) => ({
  at: `2026-0${i + 1}-01T00:00:00.000000Z`,
  trendCents,
}));

const JOB: ImportJob = {
  id: "gallery",
  kind: "DATABASE",
  status: "RUNNING",
  scope: "DATABASE",
  setCode: null,
  passcode: null,
  force: false,
  startedAt: "2026-11-30T09:12:00.000000Z",
  finishedAt: null,
  durationMs: null,
  error: null,
  cancelRequested: false,
  stages: [
    {
      stage: "SETS",
      status: "COMPLETED",
      startedAt: null,
      finishedAt: null,
      total: 1012,
      done: 1012,
      counts: { written: 1012 },
    },
    {
      stage: "CARDS",
      status: "RUNNING",
      startedAt: null,
      finishedAt: null,
      total: 13400,
      done: 6120,
      counts: { written: 6120 },
    },
    {
      stage: "TRANSLATIONS",
      status: "PENDING",
      startedAt: null,
      finishedAt: null,
      total: 0,
      done: 0,
      counts: {},
    },
    { stage: "IMAGES", status: "SKIPPED", startedAt: null, finishedAt: null, total: 0, done: 0, counts: {} },
  ],
  affectedDecks: [],
};

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-overline tracking-wider text-fg-secondary uppercase">{title}</h2>
      <div className="flex flex-wrap items-center gap-3">{children}</div>
    </section>
  );
}

/**
 * Every domain component in each of its variants, for the screenshot tests and a
 * visual check of a theme. Reached at `/__gallery`; nothing links to it.
 */
export function ComponentGallery() {
  return (
    <div className="flex flex-col gap-8">
      <h1 className="font-display text-h1">Composants</h1>
      <Section title="Rarity">
        {RARITIES.map((r) => (
          <RarityBadge key={r} rarity={r} />
        ))}
      </Section>
      <Section title="Rarity, written in full">
        {RARITIES.map((r) => (
          <RarityBadge key={r} rarity={r} full />
        ))}
      </Section>
      <Section title="Condition">
        {CONDITIONS.map((c) => (
          <ConditionChip key={c} condition={c} />
        ))}
        <ConditionChip condition="NM" full />
      </Section>
      <Section title="Language · edition">
        {LANGUAGES.map((l) => (
          <LanguageTag key={l} language={l} />
        ))}
        <FirstEditionBadge />
        <PrintingDetails rarity="ULTRA_RARE" language="FR" condition="NM" firstEdition />
      </Section>
      <Section title="Frame">
        {FRAMES.map((f) => (
          <FrameChip key={f} frame={f} />
        ))}
      </Section>
      <Section title="Attribute · level · banlist">
        {ATTRIBUTES.map((a) => (
          <AttributeIcon key={a} attribute={a} />
        ))}
        <LevelIndicator frame="EFFECT" level={8} />
        <LevelIndicator frame="XYZ" level={4} />
        <LevelIndicator frame="LINK" level={3} />
        <BanlistIndicator limit={0} />
        <BanlistIndicator limit={1} />
        <BanlistIndicator limit={2} />
      </Section>
      <Section title="Ownership · price">
        <OwnershipBadge owned={3} />
        <OwnershipBadge owned={0} />
        <Price cents={1388} />
        <Price cents={1388} accent />
        <Price cents={null} />
        <PriceTrend current={1388} reference={1200} />
        <PriceTrend current={1000} reference={1200} />
        <Sparkline points={HISTORY} />
      </Section>
      <Section title="Artwork">
        <CardThumb passcode={89631139} name="Blue-Eyes White Dragon" frame="NORMAL" />
        <CardThumb passcode={46986414} name="Dark Magician" frame="NORMAL" size="md" />
      </Section>
      <Section title="Gallery tile · M, S">
        <div className="w-full">
          <GalleryGrid size="M" label="Tiles">
            <GalleryTile
              size="M"
              passcode={46986414}
              name="Magicien Sombre"
              frame="NORMAL"
              rarity="ULTRA_RARE"
              price="23,78 €"
              quantity={3}
              quantityLabel="3 exemplaires"
              typeLine="Magicien · Normal"
              footer={
                <>
                  <span className="font-mono text-code">LOB</span>
                  <ConditionChip condition="NM" />
                </>
              }
              actions={null}
              onPreview={() => undefined}
            />
            <GalleryTile
              size="M"
              passcode={83764718}
              name="Renaissance du Monstre"
              frame="SPELL"
              rarity="ULTRA_RARE"
              moreRarities={1}
              price="dès 0,24 €"
              quantity={0}
              quantityLabel=""
              typeLine="Magie · Normale"
              footer={<OwnershipBadge owned={0} />}
              actions={null}
              onPreview={() => undefined}
              selection={{ checked: true, selecting: true, label: "Sélectionner", onChange: () => undefined }}
            />
            <GalleryTile
              size="S"
              passcode={89631139}
              name="Dragon Blanc aux Yeux Bleus"
              frame={null}
              rarity={null}
              price={null}
              quantity={1}
              quantityLabel="1 exemplaire"
              typeLine={null}
              footer={<span className="font-mono text-code">SDK</span>}
              actions={null}
              onPreview={() => undefined}
            />
          </GalleryGrid>
        </div>
      </Section>
      <Section title="Stats · filters">
        <StatCard
          dominant
          label="Valeur estimée"
          value="1 284,50 €"
          hint="Cardmarket · 31/10/2026"
          className="w-80"
        />
        <StatCard label="Cartes" value="312" hint="exemplaires" className="w-48" />
        <ActiveFilterChip label="Set" value="LOB, MRD" onRemove={() => undefined} />
      </Section>
      <Section title="Buttons">
        <Button>Contained</Button>
        <Button variant="outlined">Outlined</Button>
        <Button variant="text">Text</Button>
        <Button variant="tonal">Tonal</Button>
        <Button variant="danger">Danger</Button>
        <Button variant="dangerSolid">Danger solid</Button>
        <Button loading>Loading</Button>
        <Button disabled>Disabled</Button>
      </Section>
      <Section title="Feedback">
        <Spinner label="Chargement" />
        <Skeleton className="h-4 w-40" />
        <Progress value={42} label="Progression" className="w-60" />
        <StatusChip status="RUNNING" />
        <StatusChip status="COMPLETED" />
        <StatusChip status="FAILED" />
        <StatusChip status="CANCELLED" />
      </Section>
      <div className="grid grid-cols-2 gap-4">
        <Alert tone="info" title="Info">
          Texte d'information.
        </Alert>
        <Alert tone="success" title="Succès">
          Tout s'est bien passé.
        </Alert>
        <Alert tone="warning" title="Attention">
          À vérifier.
        </Alert>
        <Alert tone="error" title="Erreur">
          Rien n'a été perdu.
        </Alert>
      </div>
      <ImportTaskCard job={JOB} />
      <EmptyState icon={Inbox} title="État vide" actions={<Button>Action</Button>}>
        <p>Un état vide, son texte et son action.</p>
      </EmptyState>
    </div>
  );
}
