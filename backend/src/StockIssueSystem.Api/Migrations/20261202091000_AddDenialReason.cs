using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using StockIssueSystem.Api.Data;

#nullable disable

namespace StockIssueSystem.Api.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261202091000_AddDenialReason")]
public partial class AddDenialReason : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            IF COL_LENGTH(N'dbo.StockHeader', N'DenialReason') IS NULL
                ALTER TABLE dbo.StockHeader ADD DenialReason nvarchar(500) NOT NULL
                    CONSTRAINT DF_StockHeader_DenialReason DEFAULT N'';
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropColumn(name: "DenialReason", schema: "dbo", table: "StockHeader");
    }
}
