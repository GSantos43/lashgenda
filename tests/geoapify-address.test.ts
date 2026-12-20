import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  buildGeoapifyAutocompleteUrl,
  extractBrazilianCep,
  formatGeoapifyAddress,
  formatGeoapifyAreaSummary,
  isIncompleteCepQuery,
  mapBrasilApiCepToSuggestion,
  mapGeoapifyAutocompleteResults,
  mapViaCepToSuggestion,
  parseFormattedGeoapifyAddress,
  searchAddressSuggestions,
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

test("modal de edição em /atendimento/[id] usa searchAddressSuggestions + número e complemento", () => {
  const pagePath = path.join(
    process.cwd(),
    "src/app/atendimento/[id]/page.tsx"
  );
  const source = readFileSync(pagePath, "utf8");

  assert.match(source, /searchAddressSuggestions/);
  assert.match(source, /parseFormattedGeoapifyAddress/);
  assert.match(source, /admin-edit-address-num/);
  assert.match(source, /admin-edit-address-comp/);
  assert.doesNotMatch(source, /<textarea[\s\S]*?id="admin-edit-client-address"/);
});

test("extractBrazilianCep e isIncompleteCepQuery distinguem CEP completo, CEP parcial e nome de rua", () => {
  assert.equal(extractBrazilianCep("45078-212"), "45078212");
  assert.equal(extractBrazilianCep("45078212"), "45078212");
  assert.equal(extractBrazilianCep("CEP 45078-212"), "45078212");
  assert.equal(extractBrazilianCep("45078-21"), null);
  assert.equal(extractBrazilianCep("Avenida Olívia Flores"), null);

  assert.equal(isIncompleteCepQuery("45078"), true);
  assert.equal(isIncompleteCepQuery("45078-21"), true);
  assert.equal(isIncompleteCepQuery("45078-212"), false);
  assert.equal(isIncompleteCepQuery("Via Local O"), false);
});

test("searchAddressSuggestions consulta ViaCEP (e fallback BrasilAPI) para CEP exato sem cair na aproximação errada do Geoapify", async () => {
  const calledUrls: string[] = [];

  const viaCepFetch = (async (input: string | URL | Request) => {
    const url = String(input);
    calledUrls.push(url);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        cep: "45078-212",
        logradouro: "Via Local O (Vl Serrana I)",
        bairro: "Zabelê",
        localidade: "Vitória da Conquista",
        uf: "BA",
      }),
    } as Response;
  }) as typeof fetch;

  const res = await searchAddressSuggestions("45078-212", {
    fetchImpl: viaCepFetch,
  });

  assert.equal(calledUrls.length, 1);
  assert.match(calledUrls[0], /viacep\.com\.br\/ws\/45078212\/json/);
  assert.equal(res.length, 1);
  assert.equal(res[0].street, "Via Local O (Vl Serrana I)");
  assert.equal(res[0].suburb, "Zabelê");
  assert.equal(res[0].city, "Vitória da Conquista");
  assert.equal(res[0].state, "BA");
  assert.equal(res[0].postcode, "45078-212");
  assert.equal(
    res[0].line2,
    "Zabelê, Vitória da Conquista - BA, 45078-212"
  );

  // Round-trip com formatGeoapifyAddress e parseFormattedGeoapifyAddress
  const formatted = formatGeoapifyAddress({
    verifiedBase: res[0],
    streetQuery: res[0].street,
    number: "15",
    complement: "Casa",
  });
  assert.equal(
    formatted,
    "Via Local O (Vl Serrana I), 15 - Zabelê, Vitória da Conquista - BA, 45078-212 (Casa)"
  );
  assert.equal(
    formatGeoapifyAddress(parseFormattedGeoapifyAddress(formatted)),
    formatted
  );

  // CEP incompleto não dispara nenhuma chamada externa
  calledUrls.length = 0;
  const partialRes = await searchAddressSuggestions("45078-21", {
    fetchImpl: viaCepFetch,
  });
  assert.deepEqual(partialRes, []);
  assert.equal(calledUrls.length, 0);

  // Fallback BrasilAPI quando ViaCEP falha por rede
  const fallbackUrls: string[] = [];
  const fallbackFetch = (async (input: string | URL | Request) => {
    const url = String(input);
    fallbackUrls.push(url);
    if (url.includes("viacep.com.br")) {
      throw new Error("network error");
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        cep: "45078212",
        street: "Via Local O (Vl Serrana I)",
        neighborhood: "Zabelê",
        city: "Vitória da Conquista",
        state: "BA",
      }),
    } as Response;
  }) as typeof fetch;

  const fallbackRes = await searchAddressSuggestions("45078-212", {
    fetchImpl: fallbackFetch,
  });
  assert.equal(fallbackUrls.length, 2);
  assert.match(fallbackUrls[1], /brasilapi\.com\.br\/api\/cep\/v2\/45078212/);
  assert.equal(fallbackRes[0].street, "Via Local O (Vl Serrana I)");
  assert.equal(fallbackRes[0].suburb, "Zabelê");

  // CEP inexistente confirmado (ViaCEP erro:true + BrasilAPI 404) não cai em alucinação do Geoapify
  const notFoundUrls: string[] = [];
  const notFoundFetch = (async (input: string | URL | Request) => {
    const url = String(input);
    notFoundUrls.push(url);
    if (url.includes("viacep.com.br")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ erro: true }),
      } as Response;
    }
    return {
      ok: false,
      status: 404,
      json: async () => ({ message: "Not found" }),
    } as Response;
  }) as typeof fetch;

  const notFoundRes = await searchAddressSuggestions("99999-999", {
    fetchImpl: notFoundFetch,
  });
  assert.deepEqual(notFoundRes, []);
  assert.equal(
    notFoundUrls.some((u) => u.includes("geoapify.com")),
    false
  );

  // Sanidade dos mappers diretos
  assert.equal(mapViaCepToSuggestion({ erro: true }), null);
  assert.equal(mapBrasilApiCepToSuggestion({}), null);
});
