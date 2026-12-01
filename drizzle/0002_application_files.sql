CREATE TABLE `application_files` (
	`owner` text NOT NULL,
	`application_id` text NOT NULL,
	`resume_id` text NOT NULL,
	`digest` text NOT NULL,
	PRIMARY KEY(`owner`, `application_id`, `resume_id`),
	FOREIGN KEY (`owner`,`application_id`) REFERENCES `applications`(`owner`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`owner`,`resume_id`) REFERENCES `resume_versions`(`owner`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `application_file_content` ON `application_files` (`owner`,`application_id`,`digest`);--> statement-breakpoint
CREATE INDEX `application_file_resume` ON `application_files` (`owner`,`resume_id`);