using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.DataProtection;
using StockIssueSystem.Api.Data;
using StockIssueSystem.Api.Hubs;
using StockIssueSystem.Api.Models;
using StockIssueSystem.Api.Services;

var builder = WebApplication.CreateBuilder(args);

// Keep startup errors visible in Visual Studio and the terminal.
builder.Logging.ClearProviders();
builder.Logging.AddConsole();
builder.Logging.AddDebug();

builder.Services.AddControllers();
var dataProtectionKeys = new DirectoryInfo(Path.Combine(builder.Environment.ContentRootPath, "App_Data", "DataProtectionKeys"));
var dataProtection = builder.Services.AddDataProtection()
    .SetApplicationName("StockIssueSystem.Api");
try
{
    dataProtectionKeys.Create();
    dataProtection.PersistKeysToFileSystem(dataProtectionKeys);
}
catch (Exception error) when (error is UnauthorizedAccessException or IOException)
{
    // IIS application pools are often granted read-only access to the deployed
    // site. The API must still start; session tokens will be renewed after an
    // application restart until a writable key directory is configured.
    Console.Error.WriteLine($"Data-protection key persistence is unavailable: {error.Message}");
}
builder.Services.AddSingleton<StaffSession>();
builder.Services.AddSingleton<ProductImageStorage>();
builder.Services.AddSignalR();
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen();
builder.Services.AddDbContext<AppDbContext>(options =>
    options.UseSqlServer(builder.Configuration.GetConnectionString("DefaultConnection")));
builder.Services.AddScoped<FifoCostService>();

var allowedOrigins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? [];

builder.Services.AddCors(options =>
{
    options.AddPolicy("Frontend", policy =>
    {
        policy
            .SetIsOriginAllowed(origin =>
            {
                if (allowedOrigins.Contains(origin, StringComparer.OrdinalIgnoreCase))
                {
                    return true;
                }

                return Uri.TryCreate(origin, UriKind.Absolute, out var uri) && uri.IsLoopback;
            })
            .AllowAnyHeader()
            .AllowAnyMethod()
            .AllowCredentials();
    });
});

var app = builder.Build();

// This is an internal application. Keep its API reference available when it is
// started from the IDE or the local executable, regardless of environment.
app.UseSwagger();
app.UseSwaggerUI();

// รูปสินค้าต้องผ่าน UploadController เพื่ออ่านจากแชร์ ไม่ให้ static files ส่งรูปสำเนาในเครื่อง
app.UseWhen(context => !context.Request.Path.StartsWithSegments(
    "/uploads/products", StringComparison.OrdinalIgnoreCase), branch => branch.UseStaticFiles());
app.UseCors("Frontend");
app.UseMiddleware<AuditLogMiddleware>();

app.MapGet("/", () => Results.Ok(new
{
    status = "Running",
    service = "Stock Issue System API",
    health = "/api/health",
}));

app.MapControllers();
app.MapHub<NotificationHub>("/hubs/notifications");

app.Logger.LogInformation("Preparing database schema: employee department");
await EnsureEmployeeDepartmentColumn(app);
app.Logger.LogInformation("Preparing database schema: employee notification units");
await EnsureEmployeeUnitRefColumn(app);
app.Logger.LogInformation("Preparing database schema: department division");
await EnsureDepartmentDivisionColumn(app);
app.Logger.LogInformation("Preparing database schema: department units");
await EnsureDepartmentUnitNameColumn(app);
await EnsureDepartmentUnitRefColumn(app);
app.Logger.LogInformation("Preparing database schema: stock header remarks");
await EnsureStockHeaderSeparatedRemarkColumns(app);
app.Logger.LogInformation("Preparing database schema: stock header unit references");
await EnsureStockHeaderUnitRefColumn(app);
await EnsureStockHeaderUnitNameColumn(app);
await BackfillStockHeaderUnitNames(app);
app.Logger.LogInformation("Preparing stored requisition document numbers");
await EnsureStockHeaderRequestNumbers(app);
app.Logger.LogInformation("Preparing stored receive document numbers");
await EnsureStockHeaderReceiveNumbers(app);
app.Logger.LogInformation("Preparing stored cancellation document numbers");
await EnsureStockHeaderCancelNumbers(app);
app.Logger.LogInformation("Preparing stored stock adjustment document numbers");
await EnsureStockHeaderAdjustNumbers(app);
app.Logger.LogInformation("Removing unused requisition header remark");
await RemoveStockHeaderHrRemarkColumn(app);
app.Logger.LogInformation("Preparing database schema: urgent requisitions");
await EnsureStockHeaderUrgentColumns(app);
await EnsureStockHeaderBacklogReasonColumn(app);
app.Logger.LogInformation("Preparing database schema: requisition item remarks");
await EnsureStockDetailRemarkColumn(app);
app.Logger.LogInformation("Preparing database schema: document statuses");
await EnsureStockHeaderStatuses(app);
app.Logger.LogInformation("Preparing database schema: product remarks");
await EnsureProductRemarkColumn(app);
app.Logger.LogInformation("Preparing database schema: product minimum quantity");
await EnsureProductMinQtyColumn(app);
app.Logger.LogInformation("Preparing database schema: stock adjustment menu");
await EnsureStockAdjustMenu(app);
await EnsureUnits(app);
await EnsureUnitMenu(app);
app.Logger.LogInformation("Preparing database schema: requisition workflow");
await EnsureRequisitionWorkflow(app);
await EnsureRequisitionApproval(app);
await EnsureRequisitionItemDenial(app);
app.Logger.LogInformation("Preparing database schema: supplier workflow");
await EnsureSupplierWorkflow(app);
app.Logger.LogInformation("Preparing database schema: VAT setting");
await EnsureVatSettings(app);
await EnsureAuditLogTable(app);
app.Logger.LogInformation("Database schema preparation completed.");

app.Run();

static async Task EnsureUnits(WebApplication app)
{
    await using var scope = app.Services.CreateAsyncScope();
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    await db.Database.ExecuteSqlRawAsync("""
        IF OBJECT_ID(N'dbo.Unit', N'U') IS NULL
        BEGIN
            CREATE TABLE dbo.Unit (UnitId int IDENTITY(1,1) NOT NULL PRIMARY KEY, UnitName nvarchar(50) NOT NULL, UnitStatus int NOT NULL CONSTRAINT DF_Unit_Status DEFAULT 1);
            CREATE UNIQUE INDEX UX_Unit_UnitName ON dbo.Unit(UnitName);
        END
        IF NOT EXISTS (SELECT 1 FROM dbo.Unit WHERE UnitName = N'ชิ้น') INSERT INTO dbo.Unit(UnitName, UnitStatus) VALUES(N'ชิ้น', 1);
        IF NOT EXISTS (SELECT 1 FROM dbo.Unit WHERE UnitName = N'แพ็ค') INSERT INTO dbo.Unit(UnitName, UnitStatus) VALUES(N'แพ็ค', 1);
        """);
}

static async Task EnsureUnitMenu(WebApplication app)
{
    await using var scope = app.Services.CreateAsyncScope();
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    await db.Database.ExecuteSqlRawAsync("""
        IF NOT EXISTS (SELECT 1 FROM dbo.Menu WHERE MenuId = 12 OR MenuCode = 'UNITS')
        BEGIN
            SET IDENTITY_INSERT dbo.Menu ON;
            INSERT INTO dbo.Menu (MenuId, MenuCode, MenuName, MenuPath, SortOrder, IsActive)
            VALUES (12, 'UNITS', N'จัดการหน่วย', '/units', 12, 1);
            SET IDENTITY_INSERT dbo.Menu OFF;
        END
        ELSE
        BEGIN
            UPDATE dbo.Menu
            SET MenuCode = 'UNITS', MenuName = N'จัดการหน่วย', MenuPath = '/units', SortOrder = 12, IsActive = 1
            WHERE MenuId = 12 OR MenuCode = 'UNITS';
        END

        INSERT INTO dbo.EmployeeMenuPermission (EmployeeId, MenuId, CreatedDate)
        SELECT employee.EmployeeId, 12, GETDATE()
        FROM dbo.Employee employee
        WHERE (employee.Permission = '1' OR employee.Permission LIKE N'%admin%' OR employee.Permission LIKE N'%ผู้ดูแล%')
          AND NOT EXISTS (
              SELECT 1 FROM dbo.EmployeeMenuPermission permission
              WHERE permission.EmployeeId = employee.EmployeeId AND permission.MenuId = 12
          );
        """);
}

static async Task EnsureVatSettings(WebApplication app)
{
    await using var scope = app.Services.CreateAsyncScope();
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    await db.Database.ExecuteSqlRawAsync("""
        IF OBJECT_ID(N'dbo.VatSetting', N'U') IS NULL
            CREATE TABLE dbo.VatSetting (VatSettingId int NOT NULL PRIMARY KEY, VatRate decimal(5,2) NOT NULL, UpdatedAt datetime2 NOT NULL CONSTRAINT DF_VatSetting_UpdatedAt DEFAULT GETDATE());
        IF NOT EXISTS (SELECT 1 FROM dbo.VatSetting WHERE VatSettingId = 1)
            INSERT INTO dbo.VatSetting (VatSettingId, VatRate, UpdatedAt) VALUES (1, 7.00, GETDATE());
        IF COL_LENGTH('dbo.VatSetting', 'EffectiveFrom') IS NULL
            ALTER TABLE dbo.VatSetting ADD EffectiveFrom datetime2 NOT NULL CONSTRAINT DF_VatSetting_EffectiveFrom DEFAULT '19000101';
        IF OBJECT_ID(N'dbo.Menu', N'U') IS NOT NULL
        BEGIN
            UPDATE dbo.Menu SET IsActive = 0 WHERE MenuCode = 'VAT_SETTINGS' OR MenuId = 13;
            DELETE permission
            FROM dbo.EmployeeMenuPermission permission
            WHERE permission.MenuId IN (SELECT MenuId FROM dbo.Menu WHERE MenuCode = 'VAT_SETTINGS' OR MenuId = 13);
        END
        """);
}

static async Task EnsureVatSettingsMenu(WebApplication app)
{
    await using var scope = app.Services.CreateAsyncScope();
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    await db.Database.ExecuteSqlRawAsync("""
        IF NOT EXISTS (SELECT 1 FROM dbo.Menu WHERE MenuId = 13 OR MenuCode = 'VAT_SETTINGS')
        BEGIN
            SET IDENTITY_INSERT dbo.Menu ON;
            INSERT INTO dbo.Menu (MenuId, MenuCode, MenuName, MenuPath, SortOrder, IsActive) VALUES (13, 'VAT_SETTINGS', N'จัดการ VAT', '/vat-settings', 13, 1);
            SET IDENTITY_INSERT dbo.Menu OFF;
        END
        ELSE UPDATE dbo.Menu SET MenuCode = 'VAT_SETTINGS', MenuName = N'จัดการ VAT', MenuPath = '/vat-settings', SortOrder = 13, IsActive = 1 WHERE MenuId = 13 OR MenuCode = 'VAT_SETTINGS';
        INSERT INTO dbo.EmployeeMenuPermission (EmployeeId, MenuId, CreatedDate)
        SELECT employee.EmployeeId, 13, GETDATE() FROM dbo.Employee employee
        WHERE (employee.Permission = '1' OR employee.Permission LIKE N'%admin%' OR employee.Permission LIKE N'%ผู้ดูแล%')
          AND NOT EXISTS (SELECT 1 FROM dbo.EmployeeMenuPermission permission WHERE permission.EmployeeId = employee.EmployeeId AND permission.MenuId = 13);
        """);
}

static async Task EnsureRequisitionApproval(WebApplication app)
{
    await using var scope = app.Services.CreateAsyncScope();
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    await db.Database.ExecuteSqlRawAsync("""
        IF COL_LENGTH(N'dbo.StockHeader', N'ApprovedAt') IS NULL
            ALTER TABLE dbo.StockHeader ADD ApprovedAt datetime2 NULL;
        IF COL_LENGTH(N'dbo.StockHeader', N'ApprovedBy') IS NULL
            ALTER TABLE dbo.StockHeader ADD ApprovedBy int NULL;
        """);
}

static async Task EnsureRequisitionItemDenial(WebApplication app)
{
    await using var scope = app.Services.CreateAsyncScope();
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    await db.Database.ExecuteSqlRawAsync("""
        IF COL_LENGTH(N'dbo.StockDetail', N'DeniedQty') IS NULL
            ALTER TABLE dbo.StockDetail ADD DeniedQty int NULL;
        IF COL_LENGTH(N'dbo.StockDetail', N'DenyRemark') IS NULL
            ALTER TABLE dbo.StockDetail ADD DenyRemark nvarchar(500) NOT NULL CONSTRAINT DF_StockDetail_DenyRemark DEFAULT N'';
        """);
}

static async Task EnsureAuditLogTable(WebApplication app)
{
    await using var scope = app.Services.CreateAsyncScope();
    var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();

    await dbContext.Database.ExecuteSqlRawAsync("""
        IF OBJECT_ID(N'dbo.AuditLog', N'U') IS NULL
        BEGIN
            CREATE TABLE dbo.AuditLog (
                AuditLogId bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
                OccurredAt datetime2 NOT NULL,
                EmployeeId int NULL,
                EmployeeName nvarchar(100) NOT NULL CONSTRAINT DF_AuditLog_EmployeeName DEFAULT N'',
                ActionType nvarchar(10) NOT NULL,
                Resource nvarchar(250) NOT NULL,
                StatusCode int NOT NULL,
                IpAddress nvarchar(64) NOT NULL CONSTRAINT DF_AuditLog_IpAddress DEFAULT N''
            );
            CREATE INDEX IX_AuditLog_OccurredAt ON dbo.AuditLog (OccurredAt DESC);
            CREATE INDEX IX_AuditLog_EmployeeId ON dbo.AuditLog (EmployeeId);
        END
        """);
}

static async Task EnsureDepartmentDivisionColumn(WebApplication app)
{
    await using var scope = app.Services.CreateAsyncScope();
    var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();

    await dbContext.Database.ExecuteSqlRawAsync("""
        IF COL_LENGTH(N'dbo.Department', N'DivisionName') IS NULL
        BEGIN
            ALTER TABLE dbo.Department
            ADD DivisionName nvarchar(100) NOT NULL
                CONSTRAINT DF_Department_DivisionName DEFAULT N'';
        END
    """);

    await dbContext.Database.ExecuteSqlRawAsync("""
        UPDATE dbo.Department
        SET DivisionName = DepartmentName
        WHERE ISNULL(DivisionName, N'') = N'';
    """);

}

static async Task EnsureDepartmentUnitNameColumn(WebApplication app)
{
    await using var scope = app.Services.CreateAsyncScope();
    var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();

    await dbContext.Database.ExecuteSqlRawAsync("""
        IF COL_LENGTH(N'dbo.Department', N'UnitName') IS NULL
        BEGIN
            ALTER TABLE dbo.Department
            ADD UnitName nvarchar(200) NOT NULL
                CONSTRAINT DF_Department_UnitName DEFAULT N'';
        END

        IF COL_LENGTH(N'dbo.Department', N'UnitName') IS NOT NULL
        BEGIN
            DECLARE @departmentUnitDefaultConstraint sysname;
            SELECT @departmentUnitDefaultConstraint = defaultConstraint.name
            FROM sys.default_constraints defaultConstraint
            INNER JOIN sys.columns columns
                ON columns.object_id = defaultConstraint.parent_object_id
                AND columns.column_id = defaultConstraint.parent_column_id
            WHERE defaultConstraint.parent_object_id = OBJECT_ID(N'dbo.Department')
                AND columns.name = N'UnitName';

            IF @departmentUnitDefaultConstraint IS NOT NULL
                EXEC(N'ALTER TABLE dbo.Department DROP CONSTRAINT [' + @departmentUnitDefaultConstraint + N']');

            ALTER TABLE dbo.Department ALTER COLUMN UnitName nvarchar(max) NOT NULL;
            ALTER TABLE dbo.Department
            ADD CONSTRAINT DF_Department_UnitName DEFAULT N'' FOR UnitName;
        END
    """);
}

static async Task EnsureDepartmentUnitRefColumn(WebApplication app)
{
    await using var scope = app.Services.CreateAsyncScope();
    var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();

    await dbContext.Database.ExecuteSqlRawAsync("""
        IF COL_LENGTH(N'dbo.Department', N'UnitRef') IS NULL
        BEGIN
            ALTER TABLE dbo.Department
            ADD UnitRef nvarchar(50) NOT NULL
                CONSTRAINT DF_Department_UnitRef DEFAULT N'';
        END
        """);
}

static async Task EnsureEmployeeDepartmentColumn(WebApplication app)
{
    await using var scope = app.Services.CreateAsyncScope();
    var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();

    await dbContext.Database.ExecuteSqlRawAsync("""
        IF NOT EXISTS (
            SELECT 1
            FROM sys.columns columns
            INNER JOIN sys.tables tables
                ON columns.object_id = tables.object_id
            INNER JOIN sys.schemas schemas
                ON tables.schema_id = schemas.schema_id
            WHERE schemas.name = N'dbo'
                AND tables.name = N'Employee'
                AND columns.name = N'Department'
        )
        BEGIN
            ALTER TABLE dbo.Employee
            ADD Department nvarchar(50) NOT NULL
                CONSTRAINT DF_Employee_Department DEFAULT N'HR'
        END
    """);

    await dbContext.Database.ExecuteSqlRawAsync("""
        UPDATE dbo.Employee
        SET Department = N'HR'
        WHERE Department IS NULL OR LTRIM(RTRIM(Department)) = N''
    """);
}

static async Task EnsureEmployeeUnitRefColumn(WebApplication app)
{
    await using var scope = app.Services.CreateAsyncScope();
    var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();

    await dbContext.Database.ExecuteSqlRawAsync("""
        IF NOT EXISTS (
            SELECT 1
            FROM sys.columns columns
            INNER JOIN sys.tables tables
                ON columns.object_id = tables.object_id
            INNER JOIN sys.schemas schemas
                ON tables.schema_id = schemas.schema_id
            WHERE schemas.name = N'dbo'
                AND tables.name = N'Employee'
                AND columns.name = N'UnitRef'
        )
        BEGIN
            ALTER TABLE dbo.Employee
            ADD UnitRef nvarchar(100) NOT NULL
                CONSTRAINT DF_Employee_UnitRef DEFAULT N''
        END
    """);
}

static async Task EnsureStockHeaderRequestNumbers(WebApplication app)
{
    await using var scope = app.Services.CreateAsyncScope();
    var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();

    await dbContext.Database.ExecuteSqlRawAsync("""
        IF COL_LENGTH(N'dbo.StockHeader', N'RequestNo') IS NULL
        BEGIN
            ALTER TABLE dbo.StockHeader
            ADD RequestNo nvarchar(30) NOT NULL
                CONSTRAINT DF_StockHeader_RequestNo DEFAULT N'';
        END
    """);

    await dbContext.Database.ExecuteSqlRawAsync("""
        ;WITH RequisitionNumbers AS (
            SELECT
                HeaderId,
                TransactionDate,
                ROW_NUMBER() OVER (
                    PARTITION BY CONVERT(date, TransactionDate)
                    ORDER BY HeaderId
                ) AS SequenceNo
            FROM dbo.StockHeader
            WHERE DocType = N'REQUISITION'
        )
        UPDATE header
        SET RequestNo = CONCAT(
            N'RQ-',
            CONVERT(char(6), numbered.TransactionDate, 12),
            N'-',
            RIGHT(N'0000' + CONVERT(nvarchar(10), numbered.SequenceNo), 4)
        )
        FROM dbo.StockHeader header
        INNER JOIN RequisitionNumbers numbered ON numbered.HeaderId = header.HeaderId
        WHERE ISNULL(header.RequestNo, N'') = N'';

        IF NOT EXISTS (
            SELECT 1
            FROM sys.indexes
            WHERE name = N'UX_StockHeader_RequestNo'
              AND object_id = OBJECT_ID(N'dbo.StockHeader')
        )
        BEGIN
            CREATE UNIQUE INDEX UX_StockHeader_RequestNo
            ON dbo.StockHeader(RequestNo)
            WHERE RequestNo <> N'';
        END
    """);
}

static async Task EnsureStockHeaderReceiveNumbers(WebApplication app)
{
    await using var scope = app.Services.CreateAsyncScope();
    var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();

    await dbContext.Database.ExecuteSqlRawAsync("""
        IF COL_LENGTH(N'dbo.StockHeader', N'ReceiveNo') IS NULL
        BEGIN
            ALTER TABLE dbo.StockHeader
            ADD ReceiveNo nvarchar(30) NOT NULL
                CONSTRAINT DF_StockHeader_ReceiveNo DEFAULT N'';
        END
    """);

    await dbContext.Database.ExecuteSqlRawAsync("""
        ;WITH ReceiveNumbers AS (
            SELECT
                HeaderId,
                TransactionDate,
                ROW_NUMBER() OVER (
                    PARTITION BY CONVERT(date, TransactionDate)
                    ORDER BY HeaderId
                ) AS SequenceNo
            FROM dbo.StockHeader
            WHERE DocType = N'RECEIVE'
        )
        UPDATE header
        SET ReceiveNo = CONCAT(
            N'RC-',
            CONVERT(char(6), numbered.TransactionDate, 12),
            N'-',
            RIGHT(N'0000' + CONVERT(nvarchar(10), numbered.SequenceNo), 4)
        )
        FROM dbo.StockHeader header
        INNER JOIN ReceiveNumbers numbered ON numbered.HeaderId = header.HeaderId
        WHERE ISNULL(header.ReceiveNo, N'') = N'';

        IF NOT EXISTS (
            SELECT 1
            FROM sys.indexes
            WHERE name = N'UX_StockHeader_ReceiveNo'
              AND object_id = OBJECT_ID(N'dbo.StockHeader')
        )
        BEGIN
            CREATE UNIQUE INDEX UX_StockHeader_ReceiveNo
            ON dbo.StockHeader(ReceiveNo)
            WHERE ReceiveNo <> N'';
        END
    """);
}

static async Task EnsureStockHeaderCancelNumbers(WebApplication app)
{
    await using var scope = app.Services.CreateAsyncScope();
    var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();

    await dbContext.Database.ExecuteSqlRawAsync("""
        IF COL_LENGTH(N'dbo.StockHeader', N'SourceReceiveNo') IS NULL
            ALTER TABLE dbo.StockHeader ADD SourceReceiveNo nvarchar(30) NOT NULL
                CONSTRAINT DF_StockHeader_SourceReceiveNo DEFAULT N'';
        IF COL_LENGTH(N'dbo.StockHeader', N'CancelNo') IS NULL
        BEGIN
            ALTER TABLE dbo.StockHeader
            ADD CancelNo nvarchar(30) NOT NULL
                CONSTRAINT DF_StockHeader_CancelNo DEFAULT N'';
        END
    """);

    await dbContext.Database.ExecuteSqlRawAsync("""
        ;WITH CancelNumbers AS (
            SELECT
                HeaderId,
                TransactionDate,
                ROW_NUMBER() OVER (
                    PARTITION BY CONVERT(date, TransactionDate)
                    ORDER BY HeaderId
                ) AS SequenceNo
            FROM dbo.StockHeader AS candidate
            WHERE Status IN (4, 5)
              AND NOT EXISTS (
                  SELECT 1 FROM dbo.StockHeader AS reversal
                  WHERE candidate.DocType = N'RECEIVE' AND reversal.DocType = N'RECEIVE_RETURN'
                    AND reversal.SourceReceiveNo = COALESCE(NULLIF(candidate.ReceiveNo, N''), CONVERT(nvarchar(30), candidate.HeaderId))
              )
        )
        UPDATE header
        SET CancelNo = CONCAT(
            N'CN-',
            CONVERT(char(6), numbered.TransactionDate, 12),
            N'-',
            RIGHT(N'0000' + CONVERT(nvarchar(10), numbered.SequenceNo), 4)
        )
        FROM dbo.StockHeader header
        INNER JOIN CancelNumbers numbered ON numbered.HeaderId = header.HeaderId
        WHERE ISNULL(header.CancelNo, N'') = N'';

        IF NOT EXISTS (
            SELECT 1
            FROM sys.indexes
            WHERE name = N'UX_StockHeader_CancelNo'
              AND object_id = OBJECT_ID(N'dbo.StockHeader')
        )
        BEGIN
            CREATE UNIQUE INDEX UX_StockHeader_CancelNo
            ON dbo.StockHeader(CancelNo)
            WHERE CancelNo <> N'';
        END
    """);
}

static async Task EnsureStockHeaderAdjustNumbers(WebApplication app)
{
    await using var scope = app.Services.CreateAsyncScope();
    var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();

    await dbContext.Database.ExecuteSqlRawAsync("""
        IF COL_LENGTH(N'dbo.StockHeader', N'AdjustNo') IS NULL
        BEGIN
            ALTER TABLE dbo.StockHeader
            ADD AdjustNo nvarchar(30) NOT NULL
                CONSTRAINT DF_StockHeader_AdjustNo DEFAULT N'';
        END
    """);

    await dbContext.Database.ExecuteSqlRawAsync("""
        ;WITH AdjustNumbers AS (
            SELECT HeaderId, TransactionDate,
                ROW_NUMBER() OVER (PARTITION BY CONVERT(date, TransactionDate) ORDER BY HeaderId) AS SequenceNo
            FROM dbo.StockHeader
            WHERE DocType = N'ADJUST'
        )
        UPDATE header
        SET AdjustNo = CONCAT(N'AD-', CONVERT(char(6), numbered.TransactionDate, 12), N'-',
            RIGHT(N'0000' + CONVERT(nvarchar(10), numbered.SequenceNo), 4))
        FROM dbo.StockHeader header
        INNER JOIN AdjustNumbers numbered ON numbered.HeaderId = header.HeaderId
        WHERE ISNULL(header.AdjustNo, N'') = N'';

        IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX_StockHeader_AdjustNo' AND object_id = OBJECT_ID(N'dbo.StockHeader'))
        BEGIN
            CREATE UNIQUE INDEX UX_StockHeader_AdjustNo ON dbo.StockHeader(AdjustNo) WHERE AdjustNo <> N'';
        END
    """);
}

static async Task EnsureStockHeaderSeparatedRemarkColumns(WebApplication app)
{
    await using var scope = app.Services.CreateAsyncScope();
    var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();

    await dbContext.Database.ExecuteSqlRawAsync("""
        IF NOT EXISTS (
            SELECT 1
            FROM sys.columns columns
            INNER JOIN sys.tables tables
                ON columns.object_id = tables.object_id
            INNER JOIN sys.schemas schemas
                ON tables.schema_id = schemas.schema_id
            WHERE schemas.name = N'dbo'
                AND tables.name = N'StockHeader'
                AND columns.name = N'Department'
        )
        BEGIN
            ALTER TABLE dbo.StockHeader
            ADD Department nvarchar(50) NOT NULL
                CONSTRAINT DF_StockHeader_Department DEFAULT N''
        END

        IF NOT EXISTS (
            SELECT 1
            FROM sys.columns columns
            INNER JOIN sys.tables tables ON columns.object_id = tables.object_id
            INNER JOIN sys.schemas schemas ON tables.schema_id = schemas.schema_id
            WHERE schemas.name = N'dbo' AND tables.name = N'StockHeader' AND columns.name = N'Division'
        )
        BEGIN
            ALTER TABLE dbo.StockHeader
            ADD Division nvarchar(100) NOT NULL
                CONSTRAINT DF_StockHeader_Division DEFAULT N''
        END

        IF NOT EXISTS (
            SELECT 1
            FROM sys.columns columns
            INNER JOIN sys.tables tables
                ON columns.object_id = tables.object_id
            INNER JOIN sys.schemas schemas
                ON tables.schema_id = schemas.schema_id
            WHERE schemas.name = N'dbo'
                AND tables.name = N'StockHeader'
                AND columns.name = N'RequesterName'
        )
        BEGIN
            ALTER TABLE dbo.StockHeader
            ADD RequesterName nvarchar(100) NOT NULL
                CONSTRAINT DF_StockHeader_RequesterName DEFAULT N''
        END

    """);
}

static async Task EnsureStockHeaderUnitRefColumn(WebApplication app)
{
    await using var scope = app.Services.CreateAsyncScope();
    var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();

    await dbContext.Database.ExecuteSqlRawAsync("""
        IF COL_LENGTH(N'dbo.StockHeader', N'UnitRef') IS NULL
        BEGIN
            ALTER TABLE dbo.StockHeader
            ADD UnitRef nvarchar(100) NOT NULL
                CONSTRAINT DF_StockHeader_UnitRef DEFAULT N'';
        END
    """);
}

static async Task EnsureStockHeaderUnitNameColumn(WebApplication app)
{
    await using var scope = app.Services.CreateAsyncScope();
    var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();

    await dbContext.Database.ExecuteSqlRawAsync("""
        IF COL_LENGTH(N'dbo.StockHeader', N'UnitName') IS NULL
        BEGIN
            ALTER TABLE dbo.StockHeader
            ADD UnitName nvarchar(200) NOT NULL
                CONSTRAINT DF_StockHeader_UnitName DEFAULT N'';
        END
    """);
}

static async Task BackfillStockHeaderUnitNames(WebApplication app)
{
    await using var scope = app.Services.CreateAsyncScope();
    var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();

    await dbContext.Database.ExecuteSqlRawAsync("""
        UPDATE header
        SET UnitName = ISNULL(unitRef.Name1, N'')
        FROM dbo.StockHeader AS header
        INNER JOIN MARSHR.HRM.dbo.Unitref AS unitRef
            ON LTRIM(RTRIM(unitRef.UnitRefID)) COLLATE DATABASE_DEFAULT = LTRIM(RTRIM(header.UnitRef)) COLLATE DATABASE_DEFAULT
        WHERE NULLIF(LTRIM(RTRIM(header.UnitRef)), N'') IS NOT NULL;
    """);
}

static async Task RemoveStockHeaderHrRemarkColumn(WebApplication app)
{
    await using var scope = app.Services.CreateAsyncScope();
    var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();

    await dbContext.Database.ExecuteSqlRawAsync("""
        IF COL_LENGTH(N'dbo.StockHeader', N'HrRemark') IS NOT NULL
        BEGIN
            DECLARE @defaultConstraint sysname;

            SELECT @defaultConstraint = constraints.name
            FROM sys.default_constraints constraints
            INNER JOIN sys.columns columns
                ON constraints.parent_object_id = columns.object_id
                AND constraints.parent_column_id = columns.column_id
            WHERE constraints.parent_object_id = OBJECT_ID(N'dbo.StockHeader')
                AND columns.name = N'HrRemark';

            IF @defaultConstraint IS NOT NULL
                EXEC(N'ALTER TABLE dbo.StockHeader DROP CONSTRAINT [' + @defaultConstraint + N']');

            ALTER TABLE dbo.StockHeader DROP COLUMN HrRemark;
        END
    """);
}

static async Task EnsureStockHeaderBacklogReasonColumn(WebApplication app)
{
    await using var scope = app.Services.CreateAsyncScope();
    var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    await dbContext.Database.ExecuteSqlRawAsync("""
        IF COL_LENGTH(N'dbo.StockDetail', N'SourceReceiveDetailId') IS NULL
            ALTER TABLE dbo.StockDetail ADD SourceReceiveDetailId int NULL
                CONSTRAINT FK_StockDetail_SourceReceive REFERENCES dbo.StockDetail(DetailId);
        IF COL_LENGTH(N'dbo.StockHeader', N'BacklogReason') IS NULL
            ALTER TABLE dbo.StockHeader ADD BacklogReason nvarchar(500) NOT NULL
                CONSTRAINT DF_StockHeader_BacklogReason DEFAULT N'';
        IF COL_LENGTH(N'dbo.StockHeader', N'DenialReason') IS NULL
            ALTER TABLE dbo.StockHeader ADD DenialReason nvarchar(500) NOT NULL
                CONSTRAINT DF_StockHeader_DenialReason DEFAULT N'';
        IF COL_LENGTH(N'dbo.StockHeader', N'IsHousekeeping') IS NULL
            ALTER TABLE dbo.StockHeader ADD IsHousekeeping bit NOT NULL
                CONSTRAINT DF_StockHeader_IsHousekeeping DEFAULT 0;
        """);
}

static async Task EnsureStockHeaderUrgentColumns(WebApplication app)
{
    await using var scope = app.Services.CreateAsyncScope();
    var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();

    await dbContext.Database.ExecuteSqlRawAsync("""
        IF NOT EXISTS (
            SELECT 1
            FROM sys.columns columns
            INNER JOIN sys.tables tables
                ON columns.object_id = tables.object_id
            INNER JOIN sys.schemas schemas
                ON tables.schema_id = schemas.schema_id
            WHERE schemas.name = N'dbo'
                AND tables.name = N'StockHeader'
                AND columns.name = N'IsUrgent'
        )
        BEGIN
            ALTER TABLE dbo.StockHeader
            ADD IsUrgent bit NOT NULL
                CONSTRAINT DF_StockHeader_IsUrgent DEFAULT 0
        END

        IF NOT EXISTS (
            SELECT 1
            FROM sys.columns columns
            INNER JOIN sys.tables tables
                ON columns.object_id = tables.object_id
            INNER JOIN sys.schemas schemas
                ON tables.schema_id = schemas.schema_id
            WHERE schemas.name = N'dbo'
                AND tables.name = N'StockHeader'
                AND columns.name = N'UrgentRemark'
        )
        BEGIN
            ALTER TABLE dbo.StockHeader
            ADD UrgentRemark nvarchar(500) NOT NULL
                CONSTRAINT DF_StockHeader_UrgentRemark DEFAULT N''
        END
    """);
}

static async Task EnsureStockDetailRemarkColumn(WebApplication app)
{
    await using var scope = app.Services.CreateAsyncScope();
    var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();

    await dbContext.Database.ExecuteSqlRawAsync("""
        IF NOT EXISTS (
            SELECT 1
            FROM sys.columns columns
            INNER JOIN sys.tables tables
                ON columns.object_id = tables.object_id
            INNER JOIN sys.schemas schemas
                ON tables.schema_id = schemas.schema_id
            WHERE schemas.name = N'dbo'
                AND tables.name = N'StockDetail'
                AND columns.name = N'Remark'
        )
        BEGIN
            ALTER TABLE dbo.StockDetail
            ADD Remark nvarchar(500) NOT NULL
                CONSTRAINT DF_StockDetail_Remark DEFAULT N''
        END
    """);
}

static async Task EnsureStockAdjustMenu(WebApplication app)
{
    await using var scope = app.Services.CreateAsyncScope();
    var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();

    await dbContext.Database.ExecuteSqlRawAsync("""
        IF NOT EXISTS (SELECT 1 FROM dbo.Menu WHERE MenuId = 9)
        BEGIN
            SET IDENTITY_INSERT dbo.Menu ON;

            INSERT INTO dbo.Menu (MenuId, MenuCode, MenuName, MenuPath, SortOrder, IsActive)
            VALUES (9, 'STOCK_ADJUST', N'ปรับสต๊อก', '/stock-adjust', 4, 1);

            SET IDENTITY_INSERT dbo.Menu OFF;
        END
        ELSE
        BEGIN
            UPDATE dbo.Menu
            SET MenuCode = 'STOCK_ADJUST',
                MenuName = N'ปรับสต๊อก',
                MenuPath = '/stock-adjust',
                SortOrder = 4,
                IsActive = 1
            WHERE MenuId = 9;
        END

        UPDATE dbo.Menu SET SortOrder = 1 WHERE MenuCode = 'DASHBOARD';
        UPDATE dbo.Menu SET SortOrder = 2 WHERE MenuCode = 'STOCK_OUT';
        UPDATE dbo.Menu SET SortOrder = 3 WHERE MenuCode = 'STOCK_IN';
        UPDATE dbo.Menu SET SortOrder = 4 WHERE MenuCode = 'STOCK_ADJUST';
        UPDATE dbo.Menu SET SortOrder = 5 WHERE MenuCode = 'PRODUCTS';
        UPDATE dbo.Menu SET SortOrder = 6 WHERE MenuCode = 'HISTORY';
        UPDATE dbo.Menu SET SortOrder = 7 WHERE MenuCode = 'REPORTS';
        UPDATE dbo.Menu SET SortOrder = 8 WHERE MenuCode = 'USERS';
        UPDATE dbo.Menu SET SortOrder = 9 WHERE MenuCode = 'DEPARTMENTS';

        INSERT INTO dbo.EmployeeMenuPermission (EmployeeId, MenuId, CreatedDate)
        SELECT employee.EmployeeId, 9, GETDATE()
        FROM dbo.Employee employee
        WHERE employee.Permission = '1'
            AND NOT EXISTS (
                SELECT 1
                FROM dbo.EmployeeMenuPermission existingPermission
                WHERE existingPermission.EmployeeId = employee.EmployeeId
                    AND existingPermission.MenuId = 9
            );
    """);
}

static async Task EnsureRequisitionWorkflow(WebApplication app)
{
    await using var scope = app.Services.CreateAsyncScope();
    var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();

    await dbContext.Database.ExecuteSqlRawAsync("""
        IF NOT EXISTS (
            SELECT 1
            FROM sys.columns columns
            INNER JOIN sys.tables tables
                ON columns.object_id = tables.object_id
            INNER JOIN sys.schemas schemas
                ON tables.schema_id = schemas.schema_id
            WHERE schemas.name = N'dbo'
                AND tables.name = N'StockDetail'
                AND columns.name = N'FulfilledQty'
        )
        BEGIN
            ALTER TABLE dbo.StockDetail ADD FulfilledQty int NULL;
        END

        IF NOT EXISTS (
            SELECT 1
            FROM sys.columns columns
            INNER JOIN sys.tables tables ON columns.object_id = tables.object_id
            INNER JOIN sys.schemas schemas ON tables.schema_id = schemas.schema_id
            WHERE schemas.name = N'dbo'
                AND tables.name = N'StockHeader'
                AND columns.name = N'SourceRequisitionId'
        )
        BEGIN
            ALTER TABLE dbo.StockHeader ADD SourceRequisitionId int NULL;
        END

        IF NOT EXISTS (
            SELECT 1
            FROM sys.columns columns
            INNER JOIN sys.tables tables ON columns.object_id = tables.object_id
            INNER JOIN sys.schemas schemas ON tables.schema_id = schemas.schema_id
            WHERE schemas.name = N'dbo'
                AND tables.name = N'StockDetail'
                AND columns.name = N'SourceRequisitionDetailId'
        )
        BEGIN
            ALTER TABLE dbo.StockDetail ADD SourceRequisitionDetailId int NULL;
        END

        IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_StockHeader_SourceRequisitionId' AND object_id = OBJECT_ID(N'dbo.StockHeader'))
        BEGIN
            CREATE INDEX IX_StockHeader_SourceRequisitionId ON dbo.StockHeader (SourceRequisitionId);
        END

        IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_StockDetail_SourceRequisitionDetailId' AND object_id = OBJECT_ID(N'dbo.StockDetail'))
        BEGIN
            CREATE INDEX IX_StockDetail_SourceRequisitionDetailId ON dbo.StockDetail (SourceRequisitionDetailId);
        END

        IF NOT EXISTS (SELECT 1 FROM dbo.Menu WHERE MenuId = 10)
        BEGIN
            SET IDENTITY_INSERT dbo.Menu ON;

            INSERT INTO dbo.Menu (MenuId, MenuCode, MenuName, MenuPath, SortOrder, IsActive)
            VALUES (10, 'APPROVALS', N'งานจัดของ', '/approvals', 3, 1);

            SET IDENTITY_INSERT dbo.Menu OFF;
        END
        ELSE
        BEGIN
            UPDATE dbo.Menu
            SET MenuCode = 'APPROVALS',
                MenuName = N'งานจัดของ',
                MenuPath = '/approvals',
                SortOrder = 3,
                IsActive = 1
            WHERE MenuId = 10;
        END

        UPDATE dbo.Menu SET SortOrder = 1 WHERE MenuCode = 'DASHBOARD';
        UPDATE dbo.Menu SET SortOrder = 2 WHERE MenuCode = 'STOCK_OUT';
        UPDATE dbo.Menu SET SortOrder = 3 WHERE MenuCode = 'APPROVALS';
        UPDATE dbo.Menu SET SortOrder = 4 WHERE MenuCode = 'STOCK_IN';
        UPDATE dbo.Menu SET SortOrder = 5 WHERE MenuCode = 'STOCK_ADJUST';
        UPDATE dbo.Menu SET SortOrder = 6 WHERE MenuCode = 'PRODUCTS';
        UPDATE dbo.Menu SET SortOrder = 7 WHERE MenuCode = 'HISTORY';
        UPDATE dbo.Menu SET SortOrder = 8 WHERE MenuCode = 'REPORTS';
        UPDATE dbo.Menu SET SortOrder = 9 WHERE MenuCode = 'USERS';
        UPDATE dbo.Menu SET SortOrder = 10 WHERE MenuCode = 'DEPARTMENTS';

        INSERT INTO dbo.EmployeeMenuPermission (EmployeeId, MenuId, CreatedDate)
        SELECT employee.EmployeeId, 10, GETDATE()
        FROM dbo.Employee employee
        WHERE NOT EXISTS (
                SELECT 1
                FROM dbo.EmployeeMenuPermission existingPermission
                WHERE existingPermission.EmployeeId = employee.EmployeeId
                    AND existingPermission.MenuId = 10
            );
    """);

    await UpsertStatus(dbContext, RequisitionStatuses.AwaitingApproval, "รออนุมัติ", "Requisition", 10);
    await UpsertStatus(dbContext, RequisitionStatuses.Pending, "รอจัดของ", "Requisition", 6);
    await UpsertStatus(dbContext, RequisitionStatuses.Approved, "ได้ของครบ", "Requisition", 7);
    await UpsertStatus(dbContext, RequisitionStatuses.Backlog, "ค้าง", "Requisition", 8);
    await UpsertStatus(dbContext, RequisitionStatuses.Rejected, "ไม่อนุมัติ", "Requisition", 9);
    await dbContext.SaveChangesAsync();
}

static async Task EnsureProductRemarkColumn(WebApplication app)
{
    await using var scope = app.Services.CreateAsyncScope();
    var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();

    await dbContext.Database.ExecuteSqlRawAsync("""
        IF NOT EXISTS (
            SELECT 1
            FROM sys.columns columns
            INNER JOIN sys.tables tables
                ON columns.object_id = tables.object_id
            INNER JOIN sys.schemas schemas
                ON tables.schema_id = schemas.schema_id
            WHERE schemas.name = N'dbo'
                AND tables.name = N'Product'
                AND columns.name = N'ProductRemark'
        )
        BEGIN
            ALTER TABLE dbo.Product
            ADD ProductRemark nvarchar(500) NOT NULL
                CONSTRAINT DF_Product_ProductRemark DEFAULT N''
        END
    """);
}

static async Task EnsureProductMinQtyColumn(WebApplication app)
{
    await using var scope = app.Services.CreateAsyncScope();
    var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();

    await dbContext.Database.ExecuteSqlRawAsync("""
        IF NOT EXISTS (
            SELECT 1
            FROM sys.columns columns
            INNER JOIN sys.tables tables ON columns.object_id = tables.object_id
            INNER JOIN sys.schemas schemas ON tables.schema_id = schemas.schema_id
            WHERE schemas.name = N'dbo' AND tables.name = N'Product' AND columns.name = N'MinQty'
        )
        BEGIN
            ALTER TABLE dbo.Product
            ADD MinQty decimal(18, 2) NOT NULL
                CONSTRAINT DF_Product_MinQty DEFAULT (10) WITH VALUES
        END
    """);
}

static async Task EnsureStockHeaderStatuses(WebApplication app)
{
    await using var scope = app.Services.CreateAsyncScope();
    var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();

    await dbContext.Database.ExecuteSqlRawAsync("""
        IF EXISTS (
            SELECT 1
            FROM sys.columns columns
            INNER JOIN sys.tables tables
                ON columns.object_id = tables.object_id
            INNER JOIN sys.schemas schemas
                ON tables.schema_id = schemas.schema_id
            WHERE schemas.name = N'dbo'
                AND tables.name = N'Status'
                AND columns.name = N'StatusTable'
                AND columns.max_length < 100
        )
        BEGIN
            ALTER TABLE dbo.Status ALTER COLUMN StatusTable nvarchar(50) NULL
        END
    """);

    await UpsertStockHeaderStatus(dbContext, StockHeaderStatuses.Completed, "สำเร็จ", 3);
    await UpsertStockHeaderStatus(dbContext, StockHeaderStatuses.Cancelled, "ถอยยอด", 4);
    await UpsertStockHeaderStatus(dbContext, StockHeaderStatuses.PartiallyCancelled, "ถอยยอดบางส่วน", 5);

    await dbContext.SaveChangesAsync();

    await dbContext.Database.ExecuteSqlRawAsync("""
        UPDATE dbo.StockHeader
        SET Status = CASE Status
            WHEN 1 THEN 3
            WHEN 2 THEN 4
            WHEN 101 THEN 3
            WHEN 102 THEN 4
            ELSE Status
        END
        WHERE Status IN (1, 2, 101, 102)
    """);

    await dbContext.Database.ExecuteSqlRawAsync("""
        DELETE FROM dbo.Status
        WHERE StatusId IN (101, 102)
            AND StatusTable = N'StockHeader'
    """);
}

static async Task UpsertStockHeaderStatus(
    AppDbContext dbContext,
    int statusId,
    string statusName,
    int sortOrder)
{
    var status = await dbContext.Statuses.FindAsync(statusId);

    if (status is null)
    {
        dbContext.Statuses.Add(new Status
        {
            StatusId = statusId,
            StatusName = statusName,
            StatusTable = StockHeaderStatuses.TableName,
            StatusSortOrder = sortOrder,
            StatusIsActive = 1,
        });

        return;
    }

    status.StatusName = statusName;
    status.StatusTable = StockHeaderStatuses.TableName;
    status.StatusSortOrder = sortOrder;
    status.StatusIsActive = 1;
}

static async Task EnsureSupplierWorkflow(WebApplication app)
{
    await using var scope = app.Services.CreateAsyncScope();
    var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();

    await dbContext.Database.ExecuteSqlRawAsync("""
        IF OBJECT_ID(N'dbo.Supplier', N'U') IS NULL
        BEGIN
            CREATE TABLE dbo.Supplier (
                SupplierId int IDENTITY(1,1) NOT NULL CONSTRAINT PK_Supplier PRIMARY KEY,
                SupplierName nvarchar(150) NOT NULL,
                AccountId nvarchar(50) NOT NULL CONSTRAINT DF_Supplier_AccountId DEFAULT N'',
                ShortName nvarchar(150) NOT NULL CONSTRAINT DF_Supplier_ShortName DEFAULT N'',
                AccountName nvarchar(250) NOT NULL CONSTRAINT DF_Supplier_AccountName DEFAULT N'',
                Address nvarchar(500) NOT NULL CONSTRAINT DF_Supplier_Address DEFAULT N'',
                SupplierStatus int NOT NULL CONSTRAINT DF_Supplier_SupplierStatus DEFAULT 1,
                CreatedDate datetime2 NOT NULL CONSTRAINT DF_Supplier_CreatedDate DEFAULT GETDATE()
            );
        END

        IF COL_LENGTH(N'dbo.Supplier', N'AccountId') IS NULL
            ALTER TABLE dbo.Supplier ADD AccountId nvarchar(50) NOT NULL CONSTRAINT DF_Supplier_AccountId DEFAULT N'';

        IF COL_LENGTH(N'dbo.Supplier', N'ShortName') IS NULL
            ALTER TABLE dbo.Supplier ADD ShortName nvarchar(150) NOT NULL CONSTRAINT DF_Supplier_ShortName DEFAULT N'';

        IF COL_LENGTH(N'dbo.Supplier', N'AccountName') IS NULL
            ALTER TABLE dbo.Supplier ADD AccountName nvarchar(250) NOT NULL CONSTRAINT DF_Supplier_AccountName DEFAULT N'';

        IF COL_LENGTH(N'dbo.Supplier', N'Address') IS NULL
            ALTER TABLE dbo.Supplier ADD Address nvarchar(500) NOT NULL CONSTRAINT DF_Supplier_Address DEFAULT N'';

        IF COL_LENGTH(N'dbo.StockHeader', N'SupplierId') IS NULL
        BEGIN
            ALTER TABLE dbo.StockHeader ADD SupplierId int NULL;
        END

        IF COL_LENGTH(N'dbo.StockCostLot', N'SupplierId') IS NULL
        BEGIN
            ALTER TABLE dbo.StockCostLot ADD SupplierId int NULL;
        END

        IF COL_LENGTH(N'dbo.StockCostLot', N'SupplierName') IS NULL
        BEGIN
            ALTER TABLE dbo.StockCostLot ADD SupplierName nvarchar(150) NOT NULL
                CONSTRAINT DF_StockCostLot_SupplierName DEFAULT N'';
        END

        IF COL_LENGTH(N'dbo.StockIssueCost', N'SupplierId') IS NULL
        BEGIN
            ALTER TABLE dbo.StockIssueCost ADD SupplierId int NULL;
        END

        IF COL_LENGTH(N'dbo.StockIssueCost', N'SupplierName') IS NULL
        BEGIN
            ALTER TABLE dbo.StockIssueCost ADD SupplierName nvarchar(150) NOT NULL
                CONSTRAINT DF_StockIssueCost_SupplierName DEFAULT N'';
        END

        IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_StockHeader_SupplierId' AND object_id = OBJECT_ID(N'dbo.StockHeader'))
        BEGIN
            CREATE INDEX IX_StockHeader_SupplierId ON dbo.StockHeader(SupplierId);
        END

        IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_StockCostLot_SupplierId' AND object_id = OBJECT_ID(N'dbo.StockCostLot'))
        BEGIN
            CREATE INDEX IX_StockCostLot_SupplierId ON dbo.StockCostLot(SupplierId);
        END

        IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_StockIssueCost_SupplierId' AND object_id = OBJECT_ID(N'dbo.StockIssueCost'))
        BEGIN
            CREATE INDEX IX_StockIssueCost_SupplierId ON dbo.StockIssueCost(SupplierId);
        END

        IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX_Supplier_SupplierName' AND object_id = OBJECT_ID(N'dbo.Supplier'))
        BEGIN
            CREATE UNIQUE INDEX UX_Supplier_SupplierName ON dbo.Supplier(SupplierName);
        END

    """);

    await dbContext.Database.ExecuteSqlRawAsync("""
        IF NOT EXISTS (SELECT 1 FROM dbo.Menu WHERE MenuId = 11 OR MenuCode = 'SUPPLIERS')
        BEGIN
            SET IDENTITY_INSERT dbo.Menu ON;
            INSERT INTO dbo.Menu (MenuId, MenuCode, MenuName, MenuPath, SortOrder, IsActive)
            VALUES (11, 'SUPPLIERS', N'จัดการซัพพลาย', '/suppliers', 11, 1);
            SET IDENTITY_INSERT dbo.Menu OFF;
        END
        ELSE
        BEGIN
            UPDATE dbo.Menu
            SET MenuCode = 'SUPPLIERS', MenuName = N'จัดการซัพพลาย', MenuPath = '/suppliers', SortOrder = 11, IsActive = 1
            WHERE MenuId = 11 OR MenuCode = 'SUPPLIERS';
        END

        INSERT INTO dbo.EmployeeMenuPermission (EmployeeId, MenuId, CreatedDate)
        SELECT employee.EmployeeId, 11, GETDATE()
        FROM dbo.Employee employee
        WHERE employee.Permission = '1'
          AND NOT EXISTS (
              SELECT 1 FROM dbo.EmployeeMenuPermission permission
              WHERE permission.EmployeeId = employee.EmployeeId AND permission.MenuId = 11
          );
    """);

    // Run data backfills separately so SQL Server can resolve columns added above.
    await dbContext.Database.ExecuteSqlRawAsync("""
        UPDATE lot
        SET lot.SupplierId = header.SupplierId,
            lot.SupplierName = COALESCE(supplier.SupplierName, N'')
        FROM dbo.StockCostLot lot
        INNER JOIN dbo.StockHeader header ON header.HeaderId = lot.ReceiveHeaderId
        LEFT JOIN dbo.Supplier supplier ON supplier.SupplierId = header.SupplierId
        WHERE (lot.SupplierId IS NULL OR lot.SupplierId = 0)
          AND header.SupplierId IS NOT NULL;

        UPDATE issueCost
        SET issueCost.SupplierId = lot.SupplierId,
            issueCost.SupplierName = COALESCE(lot.SupplierName, N'')
        FROM dbo.StockIssueCost issueCost
        INNER JOIN dbo.StockCostLot lot ON lot.CostLotId = issueCost.CostLotId
        WHERE (issueCost.SupplierId IS NULL OR issueCost.SupplierId = 0)
          AND lot.SupplierId IS NOT NULL;
    """);
}

static async Task UpsertStatus(
    AppDbContext dbContext,
    int statusId,
    string statusName,
    string statusTable,
    int sortOrder)
{
    var status = await dbContext.Statuses.FindAsync(statusId);

    if (status is null)
    {
        dbContext.Statuses.Add(new Status
        {
            StatusId = statusId,
            StatusName = statusName,
            StatusTable = statusTable,
            StatusSortOrder = sortOrder,
            StatusIsActive = 1,
        });

        return;
    }

    status.StatusName = statusName;
    status.StatusTable = statusTable;
    status.StatusSortOrder = sortOrder;
    status.StatusIsActive = 1;
}
