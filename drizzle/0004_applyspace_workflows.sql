ALTER TABLE `applications` ADD `source_key` text;--> statement-breakpoint
CREATE INDEX `applications_by_source` ON `applications` (`owner`,`source_key`);--> statement-breakpoint
ALTER TABLE `resume_versions` ADD `kind` text DEFAULT 'resume' NOT NULL;