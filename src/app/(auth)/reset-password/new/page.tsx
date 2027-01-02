import type { Metadata } from "next";

import { NewPasswordForm } from "./new-password-form";

export const metadata: Metadata = {
	title: "Choose a new password",
};

export default function NewPasswordPage() {
	return <NewPasswordForm />;
}
