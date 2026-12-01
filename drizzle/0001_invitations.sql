CREATE TABLE `invitations` (
	`owner` text NOT NULL,
	`id` text NOT NULL,
	`sender` text NOT NULL,
	`subject` text NOT NULL,
	`body` text NOT NULL,
	`application_id` text,
	`event_id` text,
	`created` text NOT NULL,
	PRIMARY KEY(`owner`, `id`),
	FOREIGN KEY (`owner`,`application_id`) REFERENCES `applications`(`owner`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `invitations_by_owner` ON `invitations` (`owner`,`created`);