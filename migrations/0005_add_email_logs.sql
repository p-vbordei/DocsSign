CREATE TABLE `email_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`envelope_id` text,
	`recipient` text NOT NULL,
	`recipient_email` text,
	`recipient_name` text,
	`subject` text NOT NULL,
	`template_type` text NOT NULL,
	`event_type` text,
	`body_text` text,
	`body_html` text,
	`has_ics` integer DEFAULT 0 NOT NULL,
	`has_pdf` integer DEFAULT 0 NOT NULL,
	`signing_url` text,
	`status` text DEFAULT 'sent' NOT NULL,
	`message_id` text,
	`error_message` text,
	`sent_at` text DEFAULT (datetime('now')) NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`envelope_id`) REFERENCES `envelopes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_email_logs_envelope_id` ON `email_logs` (`envelope_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_email_logs_recipient` ON `email_logs` (`recipient`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_email_logs_recipient_email` ON `email_logs` (`recipient_email`);
