CREATE TABLE `deal` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`customer_id` text NOT NULL,
	`title` text NOT NULL,
	`value_cents` integer NOT NULL,
	`stage` text DEFAULT 'lead' NOT NULL,
	`close_date` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspace`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`customer_id`) REFERENCES `customer`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `deal_workspace_stage_idx` ON `deal` (`workspace_id`,`stage`);--> statement-breakpoint
CREATE INDEX `deal_customer_idx` ON `deal` (`customer_id`);