-- CreateTable
CREATE TABLE "StudioConfig" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "studioName" TEXT NOT NULL DEFAULT 'Isabele Lash',
    "professionalName" TEXT NOT NULL DEFAULT 'Camila Andrade',
    "tagline" TEXT NOT NULL DEFAULT 'Especialista em Extensão de Cílios & Olhar Marcante ✨',
    "bio" TEXT NOT NULL DEFAULT 'Realçando sua beleza natural com técnicas exclusivas, saúde ocular e durabilidade impecável.',
    "address" TEXT NOT NULL DEFAULT 'Av. Paulista, 1000 - Sala 402, Jardins - São Paulo/SP',
    "whatsapp" TEXT NOT NULL DEFAULT '5577988350460',
    "instagram" TEXT NOT NULL DEFAULT '@bellalash.studio',
    "logoUrl" TEXT NOT NULL DEFAULT '/isa.png',
    "coverUrl" TEXT NOT NULL DEFAULT 'https://images.unsplash.com/photo-1512496015851-a90fb38ba796?w=1000&auto=format&fit=crop&q=80',
    "badgesJson" TEXT NOT NULL DEFAULT '["❄️ Ambiente Climatizado", "☕ Café & Espumante", "📶 Wi-Fi Grátis", "✨ Materiais Premium"]',
    "themeMode" TEXT NOT NULL DEFAULT 'dark-rose',
    "minAdvanceHours" INTEGER NOT NULL DEFAULT 2,
    "availableSlotsJson" TEXT NOT NULL DEFAULT '["09:00", "10:30", "13:30", "15:00", "16:30", "18:00", "19:30"]',
    "portfolioJson" TEXT NOT NULL DEFAULT '["https://images.unsplash.com/photo-1583001931096-959e9a1a6223?w=500&auto=format&fit=crop&q=80","https://images.unsplash.com/photo-1512496015851-a90fb38ba796?w=500&auto=format&fit=crop&q=80","https://images.unsplash.com/photo-1522337360788-8b13dee7a37e?w=500&auto=format&fit=crop&q=80"]',
    "whatsappMessageTemplate" TEXT NOT NULL DEFAULT 'Olá! Gostaria de tirar uma dúvida sobre os procedimentos de extensão de cílios ✨',
    "adminUsername" TEXT NOT NULL DEFAULT 'isabele',
    "adminPassword" TEXT NOT NULL DEFAULT 'Deus2006.',
    "adminEmail" TEXT NOT NULL DEFAULT '',
    "superAdminUsername" TEXT NOT NULL DEFAULT 'fr4nce',
    "superAdminPassword" TEXT NOT NULL DEFAULT 'yeshua77377',
    "superAdminEmail" TEXT NOT NULL DEFAULT 'guilhermefrance9@gmail.com',
    "superAdminPasskeysJson" TEXT NOT NULL DEFAULT '[]',
    "superAdminRequire2FA" BOOLEAN NOT NULL DEFAULT false,
    "smtpHost" TEXT NOT NULL DEFAULT 'smtp.gmail.com',
    "smtpPort" INTEGER NOT NULL DEFAULT 465,
    "smtpUser" TEXT NOT NULL DEFAULT '',
    "smtpPass" TEXT NOT NULL DEFAULT '',
    "passkeysJson" TEXT NOT NULL DEFAULT '[]',
    "requirePasskey2FA" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StudioConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LinkItem" (
    "id" SERIAL NOT NULL,
    "title" TEXT NOT NULL,
    "subtitle" TEXT NOT NULL DEFAULT '',
    "url" TEXT NOT NULL,
    "icon" TEXT NOT NULL DEFAULT 'sparkles',
    "highlight" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LinkItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Service" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'Extensão de Cílios',
    "description" TEXT NOT NULL DEFAULT '',
    "price" DOUBLE PRECISION NOT NULL,
    "duration" TEXT NOT NULL DEFAULT '1h 30min',
    "imageUrl" TEXT NOT NULL DEFAULT '',
    "featured" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Service_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Appointment" (
    "id" SERIAL NOT NULL,
    "serviceId" INTEGER,
    "serviceName" TEXT NOT NULL,
    "price" DOUBLE PRECISION NOT NULL,
    "duration" TEXT NOT NULL DEFAULT '1h 30min',
    "date" TEXT NOT NULL,
    "time" TEXT NOT NULL,
    "clientName" TEXT NOT NULL,
    "clientPhone" TEXT NOT NULL,
    "clientAddress" TEXT NOT NULL DEFAULT '',
    "clientNotes" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'agendado',
    "cancelReason" TEXT NOT NULL DEFAULT '',
    "canceledBy" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Appointment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScheduleBlock" (
    "id" SERIAL NOT NULL,
    "date" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'dia',
    "startTime" TEXT NOT NULL DEFAULT '',
    "endTime" TEXT NOT NULL DEFAULT '',
    "reason" TEXT NOT NULL DEFAULT 'Agenda fechada / Folga',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScheduleBlock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BlockedClient" (
    "id" SERIAL NOT NULL,
    "phone" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT '',
    "reason" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BlockedClient_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsappEvent" (
    "id" SERIAL NOT NULL,
    "type" TEXT NOT NULL,
    "appointmentId" INTEGER,
    "clientName" TEXT NOT NULL,
    "clientPhone" TEXT NOT NULL,
    "serviceName" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "time" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "read" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatsappEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Appointment_date_status_idx" ON "Appointment"("date", "status");

-- CreateIndex
CREATE INDEX "Appointment_clientPhone_idx" ON "Appointment"("clientPhone");

-- CreateIndex
CREATE INDEX "ScheduleBlock_date_idx" ON "ScheduleBlock"("date");

-- CreateIndex
CREATE UNIQUE INDEX "BlockedClient_phone_key" ON "BlockedClient"("phone");

-- AddForeignKey
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE SET NULL ON UPDATE CASCADE;
