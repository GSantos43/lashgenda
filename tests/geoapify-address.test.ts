import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  buildGeoapifyAutocompleteUrl,
  formatGeoapifyAddress,
  formatGeoapifyAreaSummary,
  mapGeoapifyAutocompleteResults,
  parseFormattedGeoapifyAddress,
} from "@/lib/geoapify-address";

test("formatGeoapifyAddress segue o mesmo padrão de endereço com rua, número, bairro/cidade/CEP e complemento", () => {
  const formatted = formatGeoapifyAddress({
    verifiedBase: {
      street: "Avenida Olívia Flores",
      suburb: "Candeias",
      city: "Vitória da Conquista",
      state: "BA",
      postcode: "45028-610",
      formatted: "Avenida Olívia Flores, Candeias, Vitória da Conquista - BA",
    },
    streetQuery: "Avenida Olívia Flores",
    number: "120",
    complement: "Apto 201",
  });

  assert.equal(
    formatted,
    "Avenida Olívia Flores, 120 - Candeias, Vitória da Conquista - BA, 45028-610 (Apto 201)"
  );

  const withoutNumber = formatGeoapifyAddress({
    verifiedBase: {
      street: "Rua Siqueira Campos",
      suburb: "Recreio",
      city: "Vitória da Conquista",
      state: "BA",
      postcode: "",
      formatted: "Rua Siqueira Campos",
    },
    streetQuery: "Rua Siqueira Campos",
    number: "",
    complement: "",
  });

  assert.equal(
    withoutNumber,
    "Rua Siqueira Campos, S/N - Recreio, Vitória da Conquista - BA"
  );

  assert.equal(
    formatGeoapifyAddress({
      verifiedBase: null,
      streetQuery: "   ",
      number: "12",
      complement: "Casa",
    }),
    ""
  );
});

test("parseFormattedGeoapifyAddress reconstrói endereços salvos sem alterar o texto original ao abrir a edição", () => {
  const samples = [
    "Avenida Olívia Flores, 120 - Candeias, Vitória da Conquista - BA, 45028-610 (Apto 201)",
    "Rua Siqueira Campos, S/N - Recreio, Vitória da Conquista - BA",
    "Avenida Brasil, 450 - Vitória da Conquista - BA, 45028-100",
    "Rua das Flores, 45 (Fundos)",
    "Vila Serrana",
    "",
  ];

  for (const original of samples) {
    const parsed = parseFormattedGeoapifyAddress(original);
    assert.equal(formatGeoapifyAddress(parsed), original);
  }

  const parsedFull = parseFormattedGeoapifyAddress(samples[0]);
  assert.equal(parsedFull.streetQuery, "Avenida Olívia Flores");
  assert.equal(parsedFull.number, "120");
  assert.equal(parsedFull.complement, "Apto 201");
  assert.ok(parsedFull.verifiedBase);
  assert.equal(
    formatGeoapifyAreaSummary(parsedFull.verifiedBase),
    "Candeias, Vitória da Conquista - BA, 45028-610"
  );

  // Ao editar apenas o número, preserva bairro, cidade, estado e CEP
  const updatedNumber = formatGeoapifyAddress({
    ...parsedFull,
    number: "305",
  });
  assert.equal(
    updatedNumber,
    "Avenida Olívia Flores, 305 - Candeias, Vitória da Conquista - BA, 45028-610 (Apto 201)"
  );
});

test("buildGeoapifyAutocompleteUrl e mapGeoapifyAutocompleteResults montam busca no padrão Vitória da Conquista", () => {
  const url = buildGeoapifyAutocompleteUrl("Vila Serrana", "test-key");
  assert.match(url, /api\.geoapify\.com\/v1\/geocode\/autocomplete/);
  assert.match(url, /text=Vila%20Serrana/);
  assert.match(url, /filter=circle:-40\.8442,-14\.8619,25000/);
  assert.match(url, /apiKey=test-key/);

  const mapped = mapGeoapifyAutocompleteResults([
    {
      place_id: "p1",
      street: "Rua A",
      suburb: "Vila Serrana",
      city: "Vitória da Conquista",
      state_code: "BA",
      postcode: "45075-000",
      housenumber: "42",
      address_line1: "Rua A, 42",
      address_line2: "Vila Serrana, Vitória da Conquista - BA, 45075-000",
      formatted: "Rua A, 42 - Vila Serrana",
    },
    {
      place_id: "empty-invalid",
    },
  ]);

  assert.equal(mapped.length, 1);
  assert.equal(mapped[0].street, "Rua A");
  assert.equal(mapped[0].housenumber, "42");
  assert.equal(mapped[0].suburb, "Vila Serrana");
});

test("modal de edição em /atendimento/[id] usa Geoapify autocomplete + número e complemento", () => {
  const pagePath = path.join(
    process.cwd(),
    "src/app/atendimento/[id]/page.tsx"
  );
  const source = readFileSync(pagePath, "utf8");

  assert.match(source, /buildGeoapifyAutocompleteUrl/);
  assert.match(source, /parseFormattedGeoapifyAddress/);
  assert.match(source, /admin-edit-address-num/);
  assert.match(source, /admin-edit-address-comp/);
  assert.doesNotMatch(source, /<textarea[\s\S]*?id="admin-edit-client-address"/);
});
