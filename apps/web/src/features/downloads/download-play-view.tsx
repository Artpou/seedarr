import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { msg } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { ArrowLeftIcon } from "@phosphor-icons/react";
import type { Media } from "@seedarr/sdk";
import { api, unwrap } from "@seedarr/sdk";
import { formatError } from "@seedarr/shared";
import { useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";

import { useTmdbLocale } from "@/shared/hooks/use-tmdb-locale";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Container } from "@/shared/ui/container";
import { Label } from "@/shared/ui/label";

import { getStoredFiles } from "@/features/downloads/helpers/downloads.helper";
import { buildSubtitleTracks } from "@/features/downloads/helpers/subtitle-tracks.helper";
import { resolveWatchProgressPosition } from "@/features/downloads/helpers/watch-progress-persist.helper";
import { downloadQueries } from "@/features/downloads/hooks/download.queries";
import { MediaCardHorizontal } from "@/features/media/components/card/media-card-horizontal";
import { hasWatchProgress } from "@/features/media/helpers/media.helper";
import { mediaQueries } from "@/features/media/hooks/media.queries";
import { movieQueries } from "@/features/movies/hooks/movie.queries";
import { Player } from "@/features/player/components/player";
import type { MoviPlayerHandle } from "@/features/player/helpers/movi-player.helper";
import { subtitleTrackSrcMatches } from "@/features/player/helpers/movi-player.helper";
import { usePlayerKeyboardSeek } from "@/features/player/hooks/use-player-keyboard-seek";
import { SubtitleSearchDialog } from "@/features/subtitles/components/subtitle-search-dialog";
import { subtitleQueries } from "@/features/subtitles/hooks/subtitle.queries";
import { TvCarousel } from "@/features/tv/components/tv-carousel";
import { formatSeasonEpisode } from "@/features/tv/helpers/episode.helper";
import { inferEpisodeFromDownload } from "@/features/tv/helpers/episode-downloads.helper";
import { tvQueries } from "@/features/tv/hooks/tv.queries";
import { useTvMode } from "@/features/tv-mode/tv-mode-store";
import { useTvPlaybackChrome } from "@/features/tv-mode/use-tv-playback-chrome";
import { useTvPlayerKeys } from "@/features/tv-mode/use-tv-player-keys";

export interface DownloadPlayViewProps {
  id: string;
  season?: number;
  episode?: number;
}

export function DownloadPlayView({ id, season: searchSeason, episode: searchEpisode }: DownloadPlayViewProps) {
  const { t } = useLingui();
  const tvMode = useTvMode();
  const locale = useTmdbLocale();
  const queryClient = useQueryClient();

  const { data: download } = useSuspenseQuery(downloadQueries.details(id));
  // biome-ignore lint/style/noNonNullAssertion: mediaId is set for playable downloads
  const { data: media } = useSuspenseQuery(mediaQueries.details(download.mediaId!));
  const { data: mediaDownloads = [] } = useQuery({
    ...downloadQueries.byMedia(media),
    enabled: media.type === "tv",
  });
  const { data: tvPage } = useQuery({
    ...tvQueries.details(String(media.id), locale),
    enabled: media.type === "tv",
  });
  const inferredEpisode = useMemo(
    () => (media.type === "tv" ? inferEpisodeFromDownload(download) : null),
    [download, media.type],
  );
  const season = searchSeason ?? inferredEpisode?.season;
  const episode = searchEpisode ?? inferredEpisode?.episode;

  const episodeScope = useMemo(
    () => (media.type === "tv" && season != null && episode != null ? { season, episode } : undefined),
    [media.type, season, episode],
  );
  const { data: playbackInfo } = useSuspenseQuery(downloadQueries.playbackInfo(id, episodeScope));

  const { data: externalSubtitles } = useSuspenseQuery(subtitleQueries.external(id, episodeScope));

  const { data: seasonDetails } = useQuery({
    ...tvQueries.season(media.id, season ?? 0, locale),
    enabled: media.type === "tv" && season != null,
  });
  const episodeName = seasonDetails?.episodes?.find((item) => item.episode_number === episode)?.name;

  const displayName = download.torrent?.name || media.title;

  // Freeze resume position for this session — updating media.progress while watching
  // must not remount the player via startAt.
  const initialResumeRef = useRef<number | null>(null);
  if (initialResumeRef.current === null) {
    initialResumeRef.current = hasWatchProgress(media) ? (media.progress?.position ?? 0) : 0;
  }
  const resumePosition = initialResumeRef.current;

  const sessionWatchPositionRef = useRef(resumePosition);
  sessionWatchPositionRef.current = Math.max(sessionWatchPositionRef.current, resumePosition);

  const initialSubtitlePrefsRef = useRef<{ delay: number; trackSrc: string | null } | null>(null);
  if (initialSubtitlePrefsRef.current === null) {
    initialSubtitlePrefsRef.current = {
      delay: media.progress?.subtitleDelay ?? 0,
      trackSrc: media.progress?.subtitleTrackSrc ?? null,
    };
  }
  const subtitlePrefsRef = useRef(initialSubtitlePrefsRef.current);
  const persistWatchProgressRef = useRef<(options?: { allowWithoutPlayback?: boolean }) => Promise<void>>(
    async () => {},
  );
  const persistSubtitleDebounceRef = useRef<number | undefined>(undefined);

  const handleSubtitlePreferencesChange = useCallback(
    (prefs: { subtitleDelay: number; subtitleTrackSrc: string | null }) => {
      subtitlePrefsRef.current = {
        delay: prefs.subtitleDelay,
        trackSrc: prefs.subtitleTrackSrc,
      };
      window.clearTimeout(persistSubtitleDebounceRef.current);
      persistSubtitleDebounceRef.current = window.setTimeout(() => {
        if (!hasInitialSeeked.current && resumePosition > 0) return;
        void persistWatchProgressRef.current({ allowWithoutPlayback: true });
      }, 250);
    },
    [resumePosition],
  );

  const playerRef = useRef<MoviPlayerHandle | null>(null);
  const hasInitialSeeked = useRef(false);
  const errorToastedRef = useRef(false);

  const [subtitleDialogOpen, setSubtitleDialogOpen] = useState(false);

  const sourceFingerprint = `${getStoredFiles(download)[0]?.path ?? "local"}:${download.torrent?.done ? "done" : "active"}`;
  const prevFingerprint = useRef(sourceFingerprint);

  useEffect(() => {
    if (prevFingerprint.current === sourceFingerprint) return;
    prevFingerprint.current = sourceFingerprint;
    void queryClient.invalidateQueries({ queryKey: [...downloadQueries.key, id, "playback-info"] });
    errorToastedRef.current = false;
    hasInitialSeeked.current = false;
    // Recompute startat from media on next render for the new stream source.
    initialResumeRef.current = null;
  }, [sourceFingerprint, id, queryClient]);

  // Same-origin relative URL (Vite proxies /streaming in dev) so cookies work with movi-player.
  const streamUrl = useMemo(() => {
    const query = episodeScope ? `?season=${episodeScope.season}&episode=${episodeScope.episode}` : "";
    if (playbackInfo.mode === "live") return `/streaming/${id}/live${query}`;
    return `/streaming/${id}/direct${query}`;
  }, [id, playbackInfo.mode, episodeScope]);

  useEffect(() => {
    if (!download?.mediaId) return;
    const mediaId = download.mediaId;

    const persistWatchProgress = async (options?: { allowWithoutPlayback?: boolean }): Promise<void> => {
      const player = playerRef.current;
      const playerSeconds =
        player && typeof player.currentTime === "number" && Number.isFinite(player.currentTime)
          ? player.currentTime
          : sessionWatchPositionRef.current;

      const cached = queryClient.getQueryData<Media>(mediaQueries.details(mediaId).queryKey)?.progress;
      const cachedPosition = cached?.downloadId === id ? cached.position : 0;

      const { position, skip } = resolveWatchProgressPosition({
        playerSeconds,
        sessionHighWaterMark: sessionWatchPositionRef.current,
        cachedPosition,
        resumePosition,
        allowWithoutPlayback: options?.allowWithoutPlayback === true,
      });

      if (skip) return;

      sessionWatchPositionRef.current = Math.max(sessionWatchPositionRef.current, position);

      const duration = Math.floor(player?.duration || playbackInfo.duration || media.progress?.duration || 0);
      const prefs = subtitlePrefsRef.current;

      await unwrap(
        api.media[":id"].progress.$patch({
          param: { id: String(mediaId) },
          json: {
            position: Math.max(0, position),
            duration,
            downloadId: id,
            subtitleDelay: prefs.delay,
            subtitleTrackSrc: prefs.trackSrc,
          },
        }),
      );

      queryClient.setQueryData<Media>(mediaQueries.details(mediaId).queryKey, (prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          progress: {
            position: Math.max(0, position),
            duration,
            downloadId: id,
            completed: duration > 0 && position / duration >= 0.95,
            subtitleDelay: prefs.delay,
            subtitleTrackSrc: prefs.trackSrc,
            updatedAt: new Date().toISOString(),
          },
        };
      });
    };

    persistWatchProgressRef.current = persistWatchProgress;

    const saveProgress = (): void => {
      void persistWatchProgress();
    };

    const patchInterval = setInterval(() => {
      const player = playerRef.current;
      if (!player || player.paused) return;
      saveProgress();
    }, 5000);

    return () => {
      clearInterval(patchInterval);
      void persistWatchProgress({ allowWithoutPlayback: true }).finally(() => {
        void queryClient.invalidateQueries({ queryKey: mediaQueries.key });
        void queryClient.invalidateQueries({ queryKey: movieQueries.key });
        void queryClient.invalidateQueries({ queryKey: tvQueries.key });
      });
    };
  }, [download?.mediaId, id, playbackInfo.duration, media.progress?.duration, queryClient, resumePosition]);

  useEffect(
    () => () => {
      window.clearTimeout(persistSubtitleDebounceRef.current);
    },
    [],
  );

  const handlePlayer = useCallback((player: MoviPlayerHandle | null) => {
    playerRef.current = player;
  }, []);

  const canAddSubtitles = download.mediaId != null;

  useTvPlaybackChrome(tvMode && !subtitleDialogOpen);
  useTvPlayerKeys({ playerRef, active: tvMode && !subtitleDialogOpen });
  usePlayerKeyboardSeek({ playerRef, active: !tvMode && !subtitleDialogOpen });

  const subtitleSearchDialog =
    canAddSubtitles && subtitleDialogOpen ? (
      <SubtitleSearchDialog
        open={subtitleDialogOpen}
        onOpenChange={setSubtitleDialogOpen}
        tmdbId={String(download.mediaId)}
        downloadId={id}
        mediaTitle={displayName}
        mediaType={media.type}
        season={season}
        episode={episode}
        subtitleScope={episodeScope}
      />
    ) : null;

  // Fallback if startat wasn't applied — movi-player holds seeks via _pendingSeek until ready.
  const handleLoadedMetadata = useCallback(() => {
    if (hasInitialSeeked.current) return;

    const player = playerRef.current;
    if (!player) return;

    if (!resumePosition) {
      hasInitialSeeked.current = true;
      return;
    }

    hasInitialSeeked.current = true;
    if (player.currentTime < 1) {
      player.currentTime = resumePosition;
    }
  }, [resumePosition]);

  const handlePlaybackError = useCallback(
    (error?: unknown) => {
      if (errorToastedRef.current) return;
      errorToastedRef.current = true;
      const message = error != null ? formatError(error) : undefined;
      toast.error(t(msg`Playback failed`), {
        description: message || t(msg`Could not load the video stream. Check that the file is still available.`),
      });
    },
    [t],
  );

  const subtitleTracks = useMemo(() => {
    const tracks = buildSubtitleTracks(id, externalSubtitles?.paths ?? []);
    const preferred = initialSubtitlePrefsRef.current?.trackSrc;
    if (!preferred) return tracks;
    return tracks.map((track) => ({
      ...track,
      default: subtitleTrackSrcMatches(preferred, track.src),
    }));
  }, [id, externalSubtitles?.paths]);
  const subtitleTracksKey = useMemo(() => subtitleTracks.map((track) => track.src).join("|"), [subtitleTracks]);

  const backTo = media.type === "tv" ? "/tv/$id" : "/movies/$id";

  if (tvMode) {
    return (
      <>
        {subtitleSearchDialog}
        <div className="fixed inset-0 z-40 flex h-dvh min-h-0 flex-col bg-black">
          <Player
            key={subtitleTracksKey}
            src={streamUrl}
            tracks={subtitleTracks}
            startAt={resumePosition}
            initialSubtitleDelay={initialSubtitlePrefsRef.current?.delay ?? 0}
            preferredSubtitleTrackSrc={initialSubtitlePrefsRef.current?.trackSrc ?? null}
            onSubtitlePreferencesChange={handleSubtitlePreferencesChange}
            onPlayer={handlePlayer}
            onLoadedMetadata={handleLoadedMetadata}
            onError={handlePlaybackError}
            onAddSubtitles={canAddSubtitles ? () => setSubtitleDialogOpen(true) : undefined}
            enableSubtitleDelay
            tvImmersive
            className="relative flex-1 min-h-0 w-full"
          />
        </div>
      </>
    );
  }

  return (
    <Container className="max-w-7xl">
      <div className="space-y-4">
        {subtitleSearchDialog}

        <div className="flex justify-center">
          <div className="w-full md:w-[70%] space-y-3">
            <div className="flex items-center gap-2 min-w-0">
              <Button size="icon-sm" variant="ghost" asChild aria-label={t`Back to media`} icon={ArrowLeftIcon}>
                <Link to={backTo} params={{ id: String(media.id) }} />
              </Button>
              <span className="font-semibold text-base truncate">{media.title}</span>
              {media.type === "tv" && season != null && episode != null && (
                <Label variant="secondary" size="lg" className="shrink-0">
                  {formatSeasonEpisode(season, episode)}
                  {episodeName ? ` · ${episodeName}` : ""}
                </Label>
              )}
            </div>
            <Card className="pb-0 pt-0 overflow-hidden">
              <Player
                key={subtitleTracksKey}
                src={streamUrl}
                tracks={subtitleTracks}
                startAt={resumePosition}
                initialSubtitleDelay={initialSubtitlePrefsRef.current?.delay ?? 0}
                preferredSubtitleTrackSrc={initialSubtitlePrefsRef.current?.trackSrc ?? null}
                onSubtitlePreferencesChange={handleSubtitlePreferencesChange}
                onPlayer={handlePlayer}
                onLoadedMetadata={handleLoadedMetadata}
                onError={handlePlaybackError}
                onAddSubtitles={download.mediaId != null ? () => setSubtitleDialogOpen(true) : undefined}
                enableSubtitleDelay
              />
            </Card>
          </div>
        </div>

        {media.type === "tv" && tvPage?.tv && (
          <TvCarousel
            tv={tvPage.tv}
            media={media}
            downloads={mediaDownloads}
            activeSeason={season}
            activeEpisode={episode}
          />
        )}

        <MediaCardHorizontal
          media={media}
          withOverview
          withSocialActions
          withDownload
          link={{
            to: backTo,
            params: { id: String(media.id) },
          }}
        />
      </div>
    </Container>
  );
}
