CREATE TABLE `guest_sessions` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `guest_owner` ON `guest_sessions` (`owner`);--> statement-breakpoint
CREATE INDEX `guest_expiry` ON `guest_sessions` (`expires_at`);--> statement-breakpoint
CREATE INDEX `guest_created` ON `guest_sessions` (`created_at`);
--> statement-breakpoint
CREATE TRIGGER `valid_guest_applications` BEFORE INSERT ON `applications`
WHEN substr(NEW.owner, 1, 6) = 'guest:' AND NOT EXISTS (
  SELECT 1 FROM guest_sessions WHERE owner = NEW.owner AND expires_at > unixepoch() * 1000
)
BEGIN
  SELECT RAISE(ABORT, 'Guest session expired');
END;
--> statement-breakpoint
CREATE TRIGGER `valid_guest_resume_versions` BEFORE INSERT ON `resume_versions`
WHEN substr(NEW.owner, 1, 6) = 'guest:' AND NOT EXISTS (
  SELECT 1 FROM guest_sessions WHERE owner = NEW.owner AND expires_at > unixepoch() * 1000
)
BEGIN
  SELECT RAISE(ABORT, 'Guest session expired');
END;
--> statement-breakpoint
CREATE TRIGGER `valid_guest_invitations` BEFORE INSERT ON `invitations`
WHEN substr(NEW.owner, 1, 6) = 'guest:' AND NOT EXISTS (
  SELECT 1 FROM guest_sessions WHERE owner = NEW.owner AND expires_at > unixepoch() * 1000
)
BEGIN
  SELECT RAISE(ABORT, 'Guest session expired');
END;
