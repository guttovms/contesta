CREATE TABLE `claims` (
	`dispute_id` text NOT NULL,
	`position` integer NOT NULL,
	`text` text NOT NULL,
	`citations` text NOT NULL,
	`status` text NOT NULL,
	`reason` text,
	PRIMARY KEY(`dispute_id`, `position`),
	FOREIGN KEY (`dispute_id`) REFERENCES `disputes`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `disputes` (
	`id` text PRIMARY KEY NOT NULL,
	`order_id` text,
	`amount` integer NOT NULL,
	`currency` text NOT NULL,
	`reason` text NOT NULL,
	`due_by` text,
	`status` text NOT NULL,
	`recommendation` text,
	`error` text,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `evidence` (
	`dispute_id` text NOT NULL,
	`id` text NOT NULL,
	`kind` text NOT NULL,
	`from` text,
	`date` text NOT NULL,
	`text` text NOT NULL,
	PRIMARY KEY(`dispute_id`, `id`),
	FOREIGN KEY (`dispute_id`) REFERENCES `disputes`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `history` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`dispute_id` text NOT NULL,
	`at` text NOT NULL,
	`event` text NOT NULL,
	`detail` text,
	FOREIGN KEY (`dispute_id`) REFERENCES `disputes`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `orders` (
	`id` text PRIMARY KEY NOT NULL,
	`file` text NOT NULL
);
