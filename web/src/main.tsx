import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./base.css";
import Stillflow from "./stillflow/Stillflow";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Stillflow />
  </StrictMode>,
);
