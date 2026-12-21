import { redirect } from "next/navigation";

export default function ClubStaffRedirectPage() {
  redirect("/manage/club/members");
}
