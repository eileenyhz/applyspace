CREATE TABLE `account_attempts` (
	`bucket_key` text PRIMARY KEY NOT NULL,
	`expires_at` integer NOT NULL,
	`attempts` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `account_attempt_expiry` ON `account_attempts` (`expires_at`);--> statement-breakpoint
CREATE TABLE `account_sessions` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`owner`) REFERENCES `product_accounts`(`owner`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `account_session_expiry` ON `account_sessions` (`expires_at`);--> statement-breakpoint
CREATE TABLE `google_nonce_uses` (
	`digest` text PRIMARY KEY NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `google_nonce_expiry` ON `google_nonce_uses` (`expires_at`);--> statement-breakpoint
CREATE TABLE `product_accounts` (
	`owner` text PRIMARY KEY NOT NULL,
	`username` text,
	`password_hash` text,
	`google_sub` text,
	`name` text NOT NULL,
	`email` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `product_accounts_username_unique` ON `product_accounts` (`username`);--> statement-breakpoint
CREATE UNIQUE INDEX `product_accounts_google_sub_unique` ON `product_accounts` (`google_sub`);