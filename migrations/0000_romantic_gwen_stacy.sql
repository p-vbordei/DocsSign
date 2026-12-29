CREATE TABLE `audit_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`envelope_id` text NOT NULL,
	`action` text NOT NULL,
	`actor_name` text NOT NULL,
	`actor_email` text NOT NULL,
	`ip_address` text DEFAULT '127.0.0.1' NOT NULL,
	`user_agent` text DEFAULT 'DocsSign Edge / Cloudflare' NOT NULL,
	`details` text,
	`sha256_hash` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`envelope_id`) REFERENCES `envelopes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `documents` (
	`id` text PRIMARY KEY NOT NULL,
	`envelope_id` text NOT NULL,
	`name` text NOT NULL,
	`file_size` integer DEFAULT 0 NOT NULL,
	`mime_type` text DEFAULT 'application/pdf' NOT NULL,
	`page_count` integer DEFAULT 1 NOT NULL,
	`pdf_base64` text NOT NULL,
	`signed_pdf_base64` text,
	`order_index` integer DEFAULT 0 NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`envelope_id`) REFERENCES `envelopes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `envelopes` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`sender_id` text NOT NULL,
	`email_subject` text NOT NULL,
	`email_blurb` text,
	`signing_order` integer DEFAULT 0 NOT NULL,
	`expires_at` text,
	`completed_at` text,
	`void_reason` text,
	`envelope_hash` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`sender_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `fields` (
	`id` text PRIMARY KEY NOT NULL,
	`envelope_id` text NOT NULL,
	`document_id` text NOT NULL,
	`recipient_id` text NOT NULL,
	`type` text NOT NULL,
	`page_number` integer DEFAULT 1 NOT NULL,
	`x` real NOT NULL,
	`y` real NOT NULL,
	`width` real DEFAULT 140 NOT NULL,
	`height` real DEFAULT 48 NOT NULL,
	`required` integer DEFAULT 1 NOT NULL,
	`value` text,
	`label` text,
	`font_size` integer DEFAULT 14,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`envelope_id`) REFERENCES `envelopes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`document_id`) REFERENCES `documents`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`recipient_id`) REFERENCES `recipients`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `recipients` (
	`id` text PRIMARY KEY NOT NULL,
	`envelope_id` text NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`role` text DEFAULT 'signer' NOT NULL,
	`status` text DEFAULT 'waiting' NOT NULL,
	`routing_order` integer DEFAULT 1 NOT NULL,
	`signing_token` text NOT NULL,
	`token_expires_at` text,
	`viewed_at` text,
	`signed_at` text,
	`ip_address` text,
	`user_agent` text,
	`color` text DEFAULT '#005CB9',
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`envelope_id`) REFERENCES `envelopes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `recipients_signing_token_unique` ON `recipients` (`signing_token`);--> statement-breakpoint
CREATE TABLE `signatures` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`type` text NOT NULL,
	`signature_data` text NOT NULL,
	`initials_data` text,
	`font_family` text,
	`is_default` integer DEFAULT 1 NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `templates` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`description` text NOT NULL,
	`category` text DEFAULT 'General' NOT NULL,
	`document_name` text NOT NULL,
	`pdf_base64` text NOT NULL,
	`default_roles` text NOT NULL,
	`default_fields` text NOT NULL,
	`usage_count` integer DEFAULT 0 NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`avatar_url` text,
	`role` text DEFAULT 'sender' NOT NULL,
	`company` text DEFAULT 'Enterprise Corp',
	`job_title` text DEFAULT 'Executive',
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);