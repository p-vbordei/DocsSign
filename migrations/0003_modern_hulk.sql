CREATE TABLE `brands` (
	`id` text PRIMARY KEY NOT NULL,
	`company_name` text DEFAULT 'Enterprise Corp' NOT NULL,
	`logo_url` text,
	`primary_color` text DEFAULT '#005CB9' NOT NULL,
	`accent_color` text DEFAULT '#FFC820' NOT NULL,
	`header_bg_color` text DEFAULT '#002B49' NOT NULL,
	`email_header_bg` text DEFAULT '#002B49' NOT NULL,
	`footer_text` text DEFAULT 'Powered by DocsSign Enterprise Secure Signature Service',
	`terms_url` text,
	`privacy_url` text,
	`is_default` integer DEFAULT 1 NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `powerforms` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`description` text,
	`template_id` text NOT NULL,
	`sender_id` text NOT NULL,
	`is_active` integer DEFAULT 1 NOT NULL,
	`max_responses` integer,
	`responses_count` integer DEFAULT 0 NOT NULL,
	`instructions` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`template_id`) REFERENCES `templates`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`sender_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `webhook_deliveries` (
	`id` text PRIMARY KEY NOT NULL,
	`webhook_id` text NOT NULL,
	`event` text NOT NULL,
	`envelope_id` text,
	`url` text NOT NULL,
	`status` text NOT NULL,
	`status_code` integer,
	`payload` text NOT NULL,
	`response_body` text,
	`attempts` integer DEFAULT 1 NOT NULL,
	`duration_ms` integer DEFAULT 0,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`webhook_id`) REFERENCES `webhooks`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `webhooks` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`url` text NOT NULL,
	`secret` text NOT NULL,
	`events` text NOT NULL,
	`is_active` integer DEFAULT 1 NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
