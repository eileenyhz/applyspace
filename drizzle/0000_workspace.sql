CREATE TABLE `applications` (
	`owner` text NOT NULL,
	`id` text NOT NULL,
	`code` text NOT NULL,
	`company` text NOT NULL,
	`role` text NOT NULL,
	`location` text NOT NULL,
	`work_mode` text NOT NULL,
	`source` text NOT NULL,
	`posting` text NOT NULL,
	`stage` text NOT NULL,
	`outcome` text NOT NULL,
	`draft_resume` text,
	`draft_note` text NOT NULL,
	`packet` text,
	`submitted` text,
	`created` text NOT NULL,
	`updated` text NOT NULL,
	`revision` integer NOT NULL,
	PRIMARY KEY(`owner`, `id`),
	FOREIGN KEY (`owner`,`draft_resume`) REFERENCES `resume_versions`(`owner`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `application_code` ON `applications` (`owner`,`code`);--> statement-breakpoint
CREATE INDEX `application_stage_updated` ON `applications` (`owner`,`stage`,`updated`);--> statement-breakpoint
CREATE INDEX `application_updated` ON `applications` (`owner`,`updated`);--> statement-breakpoint
CREATE TABLE `events` (
	`owner` text NOT NULL,
	`id` text NOT NULL,
	`application_id` text NOT NULL,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`starts` integer NOT NULL,
	`ends` integer NOT NULL,
	`contact` text NOT NULL,
	`note` text NOT NULL,
	`status` text NOT NULL,
	`final_round` integer NOT NULL,
	`created` text NOT NULL,
	PRIMARY KEY(`owner`, `id`),
	FOREIGN KEY (`owner`,`application_id`) REFERENCES `applications`(`owner`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `event_calendar` ON `events` (`owner`,`starts`);--> statement-breakpoint
CREATE INDEX `event_application` ON `events` (`owner`,`application_id`,`starts`);--> statement-breakpoint
CREATE TABLE `brief_points` (
	`owner` text NOT NULL,
	`id` text NOT NULL,
	`application_id` text NOT NULL,
	`text` text NOT NULL,
	`origin` text NOT NULL,
	`source` text NOT NULL,
	`quote` text NOT NULL,
	`status` text NOT NULL,
	`revision` integer NOT NULL,
	`created` text NOT NULL,
	PRIMARY KEY(`owner`, `id`),
	FOREIGN KEY (`owner`,`application_id`) REFERENCES `applications`(`owner`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `points_by_application` ON `brief_points` (`owner`,`application_id`);--> statement-breakpoint
CREATE TABLE `resume_versions` (
	`owner` text NOT NULL,
	`id` text NOT NULL,
	`label` text NOT NULL,
	`content` text NOT NULL,
	`filename` text NOT NULL,
	`storage_key` text NOT NULL,
	`bytes` integer NOT NULL,
	`created` text NOT NULL,
	PRIMARY KEY(`owner`, `id`)
);
--> statement-breakpoint
CREATE INDEX `resumes_by_owner_date` ON `resume_versions` (`owner`,`created`);--> statement-breakpoint
CREATE TABLE `generation_usage` (
	`owner` text NOT NULL,
	`day` text NOT NULL,
	`amount` integer NOT NULL,
	PRIMARY KEY(`owner`, `day`)
);
