import {
  ActivityIcon,
  ArrowsClockwiseIcon,
  DownloadIcon,
  EyeIcon,
  HardDriveIcon,
  type Icon,
  PencilIcon,
  PuzzlePieceIcon,
  SignInIcon,
  SignOutIcon,
  TrashIcon,
  UserMinusIcon,
  UserPlusIcon,
  WarningIcon,
} from "@phosphor-icons/react";
import type { ActivityAction } from "@seedarr/contracts";

const ACTIVITY_ACTION_ICONS: Record<ActivityAction, Icon> = {
  USER_LOGIN: SignInIcon,
  USER_CREATE: UserPlusIcon,
  USER_LOGOUT: SignOutIcon,
  USER_DELETE: UserMinusIcon,
  USER_MODIFY: PencilIcon,
  DOWNLOAD_START: DownloadIcon,
  DOWNLOAD_DELETE: TrashIcon,
  DOWNLOAD_COMPLETE: DownloadIcon,
  DOWNLOAD_TRANSFERRED: HardDriveIcon,
  REMOTE_SYNC: ArrowsClockwiseIcon,
  ADDON_ENABLE: PuzzlePieceIcon,
  ADDON_DISABLE: PuzzlePieceIcon,
  ADDON_MODIFY: PuzzlePieceIcon,
  MEDIA_WATCH: EyeIcon,
  SYSTEM_ERROR: WarningIcon,
};

export function getActivityActionIcon(action: string): Icon {
  return ACTIVITY_ACTION_ICONS[action as ActivityAction] ?? ActivityIcon;
}

export function parseActivityMetadata(metadata: string | null): Record<string, unknown> | null {
  if (!metadata) return null;
  try {
    return JSON.parse(metadata) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function formatActivityAction(action: string): string {
  return action.replaceAll("_", " ").toLowerCase();
}
