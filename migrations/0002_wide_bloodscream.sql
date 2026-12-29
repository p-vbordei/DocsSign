ALTER TABLE `envelopes` ADD `signature_level` text DEFAULT 'SES' NOT NULL;--> statement-breakpoint
ALTER TABLE `recipients` ADD `auth_type` text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE `recipients` ADD `idv_status` text DEFAULT 'not_required';--> statement-breakpoint
ALTER TABLE `recipients` ADD `idv_data` text;--> statement-breakpoint
ALTER TABLE `recipients` ADD `kba_status` text DEFAULT 'not_required';--> statement-breakpoint
ALTER TABLE `recipients` ADD `kba_data` text;--> statement-breakpoint
ALTER TABLE `recipients` ADD `signature_level` text DEFAULT 'SES' NOT NULL;--> statement-breakpoint
ALTER TABLE `recipients` ADD `qtsp_provider` text;--> statement-breakpoint
ALTER TABLE `recipients` ADD `qes_certificate_info` text;