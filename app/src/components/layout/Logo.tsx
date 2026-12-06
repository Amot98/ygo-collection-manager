import logo from "@/assets/logo.png";

/** The ygo mark: the application icon's artwork (src-tauri/icons), shown beside the name. */
export function Logo() {
  return <img src={logo} width={32} height={32} alt="" aria-hidden className="shrink-0" />;
}
