-- Rows that only pointed at a stored copy cannot be converted to file lists: a library sync imports them again.
UPDATE `watchProgress` SET `downloadId` = NULL WHERE `downloadId` IN (SELECT `id` FROM `download` WHERE `torrent` IS NULL);
--> statement-breakpoint
DELETE FROM `download` WHERE `torrent` IS NULL;--> statement-breakpoint
ALTER TABLE `download` DROP COLUMN `remote_location`;