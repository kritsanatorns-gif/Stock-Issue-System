using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using StockIssueSystem.Api.Data;

#nullable disable
namespace StockIssueSystem.Api.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261204090000_AddHousekeeping")]
public partial class AddHousekeeping : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            IF COL_LENGTH(N'dbo.StockHeader', N'IsHousekeeping') IS NULL
                ALTER TABLE dbo.StockHeader ADD IsHousekeeping bit NOT NULL
                    CONSTRAINT DF_StockHeader_IsHousekeeping DEFAULT 0;
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropColumn(name: "IsHousekeeping", schema: "dbo", table: "StockHeader");
    }
}
