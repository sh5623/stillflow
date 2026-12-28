import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { queryClient } from "./lib/query-client";
import "./base.css";
import { AppReview } from "./stillflow/AppReview";
import Stillflow from "./stillflow/Stillflow";
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <Stillflow />
      <AppReview />
    </QueryClientProvider>
  </StrictMode>,
);
