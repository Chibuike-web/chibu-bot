import type { Metadata } from "next";

import { RequestForm } from "./request-form";

export const metadata: Metadata = {
	title: "Reset your password",
};

export default function ResetPasswordPage() {
	return <RequestForm />;
}
